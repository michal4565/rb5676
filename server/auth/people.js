// The people who have signed in, their access level, and who is signed in now.
// Both lists are stored as one record each: auth/users and auth/sessions.
import crypto from 'node:crypto';

export const ROLES = { reader: 'Reader', editor: 'Editor', admin: 'Administrator' };
const hash = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');

/** The short name of a group: "CN=Orion-Editors,OU=Groups,DC=corp" becomes "orion-editors". */
const groupName = (g) =>
  (/^cn=((?:\\.|[^,\\])+)/i.exec(String(g).trim())?.[1] || String(g)).replace(/\\(.)/g, '$1').trim().toLowerCase();

export class People {
  constructor(store, auth) {
    this.store = store;
    this.auth = auth;
  }

  async open() {
    for (const id of ['users', 'sessions']) if (!this.store.get('auth', id)) await this.store.put('auth', id, {});
    return this;
  }

  /**
   * The level of a person, in this order: named in RUNBOOK_ADMINS, set by hand in Settings,
   * given by a directory group, then the default level. Returns '' for "no access".
   */
  levelFor(person) {
    if (person.testRole) return person.testRole;
    const { admins, adminGroups, editorGroups, readerGroups, defaultRole } = this.auth;
    if (admins.includes(person.username) || (person.email && admins.includes(person.email))) return 'admin';
    const byHand = this.store.get('auth', 'users')[person.username]?.roleByHand;
    if (byHand) return byHand;
    const mine = new Set(person.groups.map(groupName));
    const inOne = (groups) => groups.some((g) => mine.has(groupName(g)));
    if (inOne(adminGroups)) return 'admin';
    if (inOne(editorGroups)) return 'editor';
    if (inOne(readerGroups)) return 'reader';
    return defaultRole;
  }

  /** Saves the person and starts a session. Returns the secret for the cookie. Only its hash is stored. */
  async signIn(person, role) {
    const at = new Date().toISOString();
    const { username, name, email } = person;
    await this.store.update('auth', 'users', (users) => {
      users[username] = { ...users[username], username, name, email, role, lastSignIn: at };
    });
    const token = crypto.randomBytes(32).toString('base64url');
    await this.store.update('auth', 'sessions', (sessions) => {
      for (const [key, s] of Object.entries(sessions)) if (this.#ended(s)) delete sessions[key];
      sessions[hash(token)] = { username, startedAt: at, seenAt: at };
    });
    return token;
  }

  #ended(session) {
    const minutesSince = (at) => (Date.now() - Date.parse(at)) / 60000;
    return (
      minutesSince(session.seenAt) > this.auth.idleMinutes ||
      minutesSince(session.startedAt) > this.auth.sessionHours * 60
    );
  }

  /** The person this cookie belongs to, or null. */
  async whoHas(token) {
    if (!token) return null;
    const key = hash(token);
    const session = this.store.get('auth', 'sessions')[key];
    if (!session || this.#ended(session)) return null;
    if (Date.now() - Date.parse(session.seenAt) > 60000) {
      await this.store.update('auth', 'sessions', (sessions) => {
        if (sessions[key]) sessions[key].seenAt = new Date().toISOString();
      });
    }
    return this.store.get('auth', 'users')[session.username] || null;
  }

  /** The people who used the app in the last 15 minutes. */
  activeNow() {
    const recent = Object.values(this.store.get('auth', 'sessions')).filter(
      (s) => Date.now() - Date.parse(s.seenAt) < 15 * 60000,
    );
    return new Set(recent.map((s) => s.username)).size;
  }

  signOut(token) {
    return this.store.update('auth', 'sessions', (sessions) => {
      delete sessions[hash(token)];
    });
  }

  list() {
    return Object.values(this.store.get('auth', 'users'))
      .map((u) => ({ ...u, roleLabel: ROLES[u.role], fixed: this.auth.admins.includes(u.username) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Sets a level by hand, or goes back to the directory groups when role is empty. Signs the person out. */
  async setLevel(username, role) {
    await this.store.update('auth', 'users', (users) => {
      const user = Object.hasOwn(users, username) && users[username];
      if (!user) throw Object.assign(new Error('Person not found'), { status: 404 });
      if (role) {
        user.roleByHand = role;
        user.role = role;
      } else delete user.roleByHand;
    });
    await this.store.update('auth', 'sessions', (sessions) => {
      for (const [key, s] of Object.entries(sessions)) if (s.username === username) delete sessions[key];
    });
  }
}
