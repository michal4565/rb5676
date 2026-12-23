// Checks a user ID and password against the company directory (LDAP / Active Directory).
//
// Way 1, recommended: a service account signs in, finds the person, and the password is
//        then checked by signing in as exactly that person.
// Way 2, no service account: the person signs in directly as id@domain (or a template).
//
// The password is used for that one check. It is never stored or logged.
import fs from 'node:fs';
import crypto from 'node:crypto';
import ldap from 'ldapjs';

const BAD_LOGIN = 'Invalid user ID or password.';
const ATTRIBUTES = [
  'samaccountname',
  'userprincipalname',
  'displayname',
  'givenname',
  'sn',
  'mail',
  'memberof',
  'distinguishedname',
  'useraccountcontrol',
];
const ACCOUNT_DISABLED = 2; // a bit in userAccountControl

const problem = (status, message) => Object.assign(new Error(message), { status });
const short = (e) =>
  String(e.message || e.name)
    .replace(/\s+/g, ' ')
    .slice(0, 200);

/** The names of the settings that are still missing. Empty means the directory can be used. */
export function ldapProblems(c) {
  if (c.mockUsers.length) return [];
  const missing = [];
  if (!c.url) missing.push('RUNBOOK_LDAP_URL');
  if (!c.baseDn) missing.push('RUNBOOK_LDAP_BASE_DN');
  if (c.serviceDn || c.servicePassword) {
    if (!c.serviceDn) missing.push('RUNBOOK_LDAP_SERVICE_DN');
    if (!c.servicePassword) missing.push('RUNBOOK_LDAP_SERVICE_PASSWORD');
  } else if (!c.domainSuffix && !c.bindTemplate) {
    missing.push('RUNBOOK_LDAP_SERVICE_DN and RUNBOOK_LDAP_SERVICE_PASSWORD, or RUNBOOK_LDAP_DOMAIN_SUFFIX');
  }
  return missing;
}

/** Accepts jd12345, CORP\jd12345 and jd12345@corp.example.com. */
export const validUsername = (u) =>
  typeof u === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}([@\\][A-Za-z0-9._-]{1,100})?$/.test(u.trim());
export const bareUsername = (u) => String(u).trim().replace(/^.*\\/, '').replace(/@.*$/, '');
/** Makes text safe inside a search filter, so nobody can change the search. */
export const escapeFilter = (v) =>
  String(v).replace(/[\\*()\0]/g, (c) => `\\${c.charCodeAt(0).toString(16).padStart(2, '0')}`);

/**
 * The name used to sign in directly. It always uses the domain from the settings, never one that
 * was typed, so the person who is checked is the same person who is then looked up.
 */
export function bindName(c, username) {
  const id = bareUsername(username);
  if (c.bindTemplate) return c.bindTemplate.replaceAll('{username}', () => id);
  return `${id}@${c.domainSuffix.replace(/^@/, '')}`;
}

function connect(c) {
  const tlsOptions = { rejectUnauthorized: c.tlsVerify };
  if (c.caFile) tlsOptions.ca = [fs.readFileSync(c.caFile)];
  const client = ldap.createClient({
    url: c.url,
    timeout: c.timeoutMs,
    connectTimeout: c.timeoutMs,
    tlsOptions,
    reconnect: false,
  });
  client.on('error', (e) => console.warn(`LDAP connection error: ${short(e)}`));
  return client;
}

function disconnect(client) {
  try {
    client.unbind(() => {});
  } catch {
    /* already closed */
  }
  try {
    client.destroy();
  } catch {
    /* already closed */
  }
}

const bind = (client, name, password) =>
  new Promise((resolve, reject) => {
    // A connection problem is reported as an event, not through the callback.
    client.on('connectError', reject);
    client.on('connectTimeout', () => reject(new Error('timeout')));
    client.bind(name, password, (e) => (e ? reject(e) : resolve()));
  });

function search(client, c, username) {
  const filter = c.searchFilter.replaceAll('{username}', () => escapeFilter(bareUsername(username)));
  return new Promise((resolve, reject) => {
    client.search(
      c.baseDn,
      { filter, scope: 'sub', attributes: ATTRIBUTES, sizeLimit: 2, timeLimit: 10 },
      (e, result) => {
        if (e) return reject(e);
        const found = [];
        result.on('searchEntry', (entry) => found.push(readEntry(entry)));
        result.on('error', reject);
        result.on('end', () => resolve(found));
      },
    );
  });
}

function readEntry(entry) {
  const values = {};
  for (const a of entry.pojo.attributes) values[a.type.toLowerCase()] = a.values.map(String);
  const first = (name) => values[name]?.[0] || '';
  return {
    first,
    groups: values.memberof || [],
    dn: String(entry.pojo.objectName || '') || first('distinguishedname'),
  };
}

const AD_REASON = {
  525: 'the user ID does not exist in this directory',
  '52e': 'the password is wrong (or the bind name has the wrong form)',
  530: 'sign-in is not allowed at this time of day',
  531: 'sign-in is not allowed from this workstation',
  532: 'the password has expired',
  533: 'the account is disabled',
  701: 'the account has expired',
  773: 'the user must change the password first',
  775: 'the account is locked',
};

/** Writes the real reason to the log, and returns a message that is safe to show. */
function explain(e, c, bound) {
  const text = `${e.code || ''} ${e.name || ''} ${e.message || ''}`;
  if (/InvalidCredentials|invalid credentials|\b49\b/i.test(text)) {
    const code = /data ([0-9a-f]{3})/i.exec(text)?.[1]?.toLowerCase();
    console.warn(
      `LDAP: "${bound}" was refused: ${AD_REASON[code] || 'invalid credentials'}${code ? ` (code ${code})` : ''}. The person sees only "${BAD_LOGIN}"`,
    );
    return problem(401, BAD_LOGIN);
  }
  if (/self[- ]signed|unable to verify|UNABLE_TO_GET_ISSUER|CERT_|certificate/i.test(text)) {
    console.error(
      `LDAP: the directory's certificate is not trusted (${short(e)}). Give the root CA with NODE_EXTRA_CA_CERTS=<file> or RUNBOOK_LDAP_CA_FILE=<file>.`,
    );
    return problem(503, 'The directory server could not be trusted (certificate). Tell the application owners.');
  }
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|timeout|socket/i.test(text)) {
    console.error(
      `LDAP: cannot reach ${c.url} (${short(e)}). Check the address, the port, the VPN and the firewall rule.`,
    );
    return problem(
      503,
      'The directory server could not be reached. Try again in a moment. Tell the application owners if it keeps happening.',
    );
  }
  console.error(`LDAP: unexpected failure (${e.name}: ${short(e)})`);
  return problem(502, 'The directory sign-in failed unexpectedly. Tell the application owners.');
}

function toPerson(entry, c, typed) {
  const first = entry?.first || (() => '');
  const username = (first('samaccountname') || bareUsername(typed)).toLowerCase();
  const domain = c.domainSuffix.replace(/^@/, '');
  const fullName = [first('givenname'), first('sn')].filter(Boolean).join(' ');
  return {
    username,
    name: fullName || first('displayname') || username,
    email: (first('mail') || (domain ? `${username}@${domain}` : '')).toLowerCase(),
    groups: entry?.groups || [],
  };
}

async function findWithServiceAccount(c, username) {
  const client = connect(c);
  try {
    try {
      await bind(client, c.serviceDn, c.servicePassword);
    } catch (e) {
      console.error(
        `LDAP: the service account "${c.serviceDn}" could not sign in (${short(e)}). Check RUNBOOK_LDAP_SERVICE_DN and RUNBOOK_LDAP_SERVICE_PASSWORD.`,
      );
      if (/InvalidCredentials|\b49\b/i.test(`${e.name} ${e.code}`))
        throw problem(
          503,
          'The directory could not be used for sign-in right now (service account). Tell the application owners.',
        );
      throw explain(e, c, c.serviceDn);
    }
    try {
      return await search(client, c, username);
    } catch (e) {
      console.error(`LDAP: the search under ${c.baseDn} failed (${short(e)}). Check RUNBOOK_LDAP_BASE_DN.`);
      throw problem(503, 'The directory search failed. Tell the application owners.');
    }
  } finally {
    disconnect(client);
  }
}

async function signInWithServiceAccount(c, username, password) {
  const found = await findWithServiceAccount(c, username);
  if (found.length !== 1) {
    console.warn(
      found.length
        ? `LDAP: more than one entry matches "${bareUsername(username)}". Narrow RUNBOOK_LDAP_BASE_DN or RUNBOOK_LDAP_SEARCH_FILTER.`
        : `LDAP: no entry matches "${bareUsername(username)}" under ${c.baseDn}.`,
    );
    throw problem(401, BAD_LOGIN);
  }
  const [entry] = found;
  if (!entry.dn) throw problem(401, BAD_LOGIN);
  if (Number(entry.first('useraccountcontrol')) & ACCOUNT_DISABLED) {
    console.warn(`LDAP: "${entry.dn}" is a disabled account.`);
    throw problem(401, BAD_LOGIN);
  }
  const client = connect(c);
  try {
    await bind(client, entry.dn, password);
  } catch (e) {
    throw explain(e, c, entry.dn);
  } finally {
    disconnect(client);
  }
  return toPerson(entry, c, username);
}

async function signInDirectly(c, username, password) {
  const client = connect(c);
  try {
    const name = bindName(c, username);
    try {
      await bind(client, name, password);
    } catch (e) {
      throw explain(e, c, name);
    }
    let found = [];
    try {
      found = await search(client, c, username);
    } catch (e) {
      console.warn(`LDAP: signed in, but the profile search failed (${short(e)}). Only the user ID is known.`);
    }
    return toPerson(found.length === 1 ? found[0] : null, c, username);
  } finally {
    disconnect(client);
  }
}

function signInAsTestUser(user, password) {
  const hash = (s) => crypto.createHash('sha256').update(s).digest();
  if (!crypto.timingSafeEqual(hash(password), hash(user.password))) throw problem(401, BAD_LOGIN);
  return {
    username: user.id,
    name: user.name || user.id,
    email: `${user.id}@example.test`,
    groups: [],
    testRole: user.role,
  };
}

/** Returns { username, name, email, groups } when the password is right. Throws otherwise. */
export async function authenticate(c, username, password) {
  const missing = ldapProblems(c);
  if (missing.length) throw problem(503, `Directory sign-in is not set up yet. Missing: ${missing.join(', ')}.`);
  // An empty password must never be sent: many directories answer "success" to it.
  if (
    !validUsername(username) ||
    typeof password !== 'string' ||
    !password ||
    password.length > 256 ||
    password.includes('\0')
  ) {
    throw problem(400, 'Enter your user ID and password.');
  }
  const testUser = c.mockUsers.find((u) => u.id === bareUsername(username).toLowerCase());
  if (testUser) return signInAsTestUser(testUser, password);
  if (!c.url) throw problem(401, BAD_LOGIN);
  return c.serviceDn && c.servicePassword
    ? signInWithServiceAccount(c, username, password)
    : signInDirectly(c, username, password);
}
