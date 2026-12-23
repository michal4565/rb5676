// Sign-in, sign-out, and what each access level may do.
import crypto from 'node:crypto';
import { fail, str, oneOf } from '../helpers.js';
import { authenticate, bareUsername, ldapProblems } from './ldap.js';
import { People, ROLES } from './people.js';

const COOKIE = 'runbook_session';
const MAX_WRONG = 5;
const PAUSE_MINUTES = 10;

/** A Reader may look at everything and write an update. All other changes need an Editor. */
const READER_MAY_POST = [/^\/auth\//, /^\/runbooks\/[\w-]+\/updates$/];
/** These change how the app itself works. */
const ADMIN_ONLY = [/^\/settings$/, /^\/catalog$/, /^\/people(\/|$)/, /^\/usage/, /^\/connections$/];
/** Most people may look at the settings, but not at who uses the app. */
const ADMIN_ONLY_TO_READ = [/^\/people/, /^\/usage/];

const readCookie = (req) => new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(req.get('cookie') || '')?.[1] || '';
const isHttps = (req) => req.secure || req.get('x-forwarded-proto')?.split(',')[0].trim() === 'https';
const setCookie = (req, res, value) =>
  res.cookie(COOKIE, value, { httpOnly: true, sameSite: 'lax', secure: isHttps(req) });

/** What was typed is only logged when it looks like a user ID. It could be a password in the wrong box. */
const typedId = (text) =>
  /^[A-Za-z]{2}\d{5}$/.test(str(text)) ? str(text).toLowerCase() : `(not a user ID: ${str(text).length} characters)`;
const WHY_FAILED = {
  400: 'the user ID or the password was missing or not usable',
  401: 'wrong user ID or password',
  403: 'signed in correctly but has no access (not in an allowed group)',
  429: 'paused after too many wrong passwords',
};

export async function addAuth(api, { store, config, activity }) {
  const { auth } = config;
  const people = await new People(store, auth).open();

  // ---- Too many wrong passwords. The pause is shorter than the directory's own lock, so nobody's account gets locked.
  const wrong = new Map();
  const triesOf = (id) => {
    const w = wrong.get(id);
    if (w && Date.now() < w.until) return w;
    wrong.delete(id);
    return { count: 0, until: 0 };
  };
  setInterval(() => {
    for (const id of wrong.keys()) triesOf(id);
  }, 60000).unref();

  async function checkPassword(username, password) {
    const id = bareUsername(str(username, 200)).toLowerCase();
    const before = triesOf(id);
    if (before.count >= MAX_WRONG)
      fail(
        429,
        `Too many wrong passwords for this user ID. Try again in ${Math.ceil((before.until - Date.now()) / 60000)} minute(s).`,
      );
    // Counted before the check, so many tries at the same moment are counted too.
    wrong.set(id, { count: before.count + 1, until: Date.now() + PAUSE_MINUTES * 60000 });
    try {
      const person = await authenticate(auth.ldap, username, password);
      wrong.delete(id);
      return person;
    } catch (e) {
      const w = wrong.get(id);
      if (e.status !== 401 && w) w.count--; // the directory was at fault, not the person
      throw e;
    }
  }

  // ---- The shared passcode, for a team without a directory
  const passcodeCookie =
    auth.passcode && crypto.createHmac('sha256', auth.passcode).update('orion-runbook').digest('hex');
  const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  let passcodeTries = 0;
  setInterval(() => {
    passcodeTries = 0;
  }, 60000).unref();

  function checkPasscode(passcode) {
    if (++passcodeTries > 20) fail(429, 'Too many tries. Wait one minute.');
    const typed = crypto.createHmac('sha256', str(passcode, 200)).update('orion-runbook').digest('hex');
    if (!same(typed, passcodeCookie)) fail(401, 'Wrong passcode.');
    return typed;
  }

  // ---- Who is asking? Runs before every request.
  api.use(async (req, res, next) => {
    if (auth.mode === 'ldap') {
      const user = await people.whoHas(readCookie(req));
      req.user = user && {
        username: user.username,
        name: user.name,
        email: user.email,
        role: user.role,
        label: `${user.name} (${user.username})`,
      };
    } else if (auth.mode === 'off' || same(readCookie(req), passcodeCookie)) {
      // Without a directory the name is only what the person typed at the top of the page.
      let typed = '';
      try {
        typed = decodeURIComponent(req.get('X-User') || '');
      } catch {
        /* not a valid name */
      }
      const name = str(typed, 80).replace(/[\r\n]/g, ' ');
      req.user = { name, role: 'admin', label: name };
    }
    next();
  });

  api.get('/auth/me', (req, res) => {
    const missing = auth.mode === 'ldap' ? ldapProblems(auth.ldap) : [];
    res.json({
      mode: auth.mode,
      signedIn: !!req.user,
      user: req.user ? { ...req.user, roleLabel: ROLES[req.user.role] } : null,
      missing,
    });
  });

  api.post('/auth/login', async (req, res) => {
    const { username, password, passcode } = req.body || {};
    if (auth.mode === 'passcode') {
      setCookie(req, res, checkPasscode(passcode));
      return res.json({ ok: true });
    }
    if (auth.mode !== 'ldap') fail(400, 'Sign-in is not switched on.');
    try {
      const person = await checkPassword(username, password);
      const role = people.levelFor(person);
      if (!role)
        fail(
          403,
          'You signed in correctly, but your directory groups do not give access to this application. Ask the application owners to add you.',
        );
      setCookie(req, res, await people.signIn(person, role));
      console.log(`SIGN-IN  ${person.username}, ${person.name}, ${ROLES[role]}, ${req.ip}`);
      activity.record({ ...person, role }, 'sign-in', 'Signed in');
      res.json({ ok: true });
    } catch (e) {
      activity.record(
        { username: typedId(username) },
        'refused',
        `Could not sign in: ${WHY_FAILED[e.status] || 'directory problem'}`,
      );
      console.warn(
        `SIGN-IN FAILED  ${typedId(username)}, ${WHY_FAILED[e.status] || 'the directory could not be used (see the line above)'}, ${req.ip}`,
      );
      throw e;
    }
  });

  api.post('/auth/logout', async (req, res) => {
    if (auth.mode === 'ldap' && req.user) {
      await people.signOut(readCookie(req));
      console.log(`SIGN-OUT  ${req.user.username}, ${req.user.name}`);
      activity.record(req.user, 'sign-in', 'Signed out');
    }
    res.clearCookie(COOKIE).json({ ok: true });
  });

  // ---- Everything after this line needs a sign-in and the right level
  api.use((req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.', signIn: true });
    const { role } = req.user;
    const changes = !['GET', 'HEAD'].includes(req.method);
    const adminOnly = (changes ? ADMIN_ONLY : ADMIN_ONLY_TO_READ).some((re) => re.test(req.path));
    const needs =
      adminOnly && role !== 'admin'
        ? 'Administrator'
        : changes && role === 'reader' && !READER_MAY_POST.some((re) => re.test(req.path))
          ? 'Editor'
          : '';
    if (!needs) return next();
    console.warn(`ACCESS DENIED  ${req.user.username}, ${ROLES[role]}, ${req.method} ${req.path}, needs ${needs}`);
    return res.status(403).json({
      error: `Your access level is ${ROLES[role]}. This needs the level ${needs}. Ask the application owners.`,
    });
  });

  // ---- People and their levels
  api.get('/people', (req, res) => res.json(people.list()));
  api.patch('/people/:username', async (req, res) => {
    if (req.params.username === req.user.username) fail(400, 'You cannot change your own level.');
    const role = req.body.role ? oneOf(req.body.role, Object.keys(ROLES), 'level') : '';
    await people.setLevel(req.params.username, role);
    console.log(
      `ACCESS LEVEL  ${req.params.username}: ${role ? ROLES[role] : 'from the directory groups'}, by ${req.user.username}`,
    );
    activity.record(
      req.user,
      'settings',
      `Set the level of ${req.params.username} to ${role ? ROLES[role] : 'the directory groups'}`,
      '/settings',
    );
    res.json(people.list());
  });
  return people;
}

/** Whose name goes in the activity record. */
export const who = (req) => req.user.label || fail(400, 'Enter your name first (top right).');
