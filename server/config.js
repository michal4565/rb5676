// Every setting comes from environment variables (the .env file). See .env.example.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const absolute = (folder) => path.resolve(ROOT, folder);
/**
 * Keeps only the address of the server. A longer one, copied from a curl command or from the
 * browser, is accepted too: https://site/rest/api/3/issue/ becomes https://site
 */
const url = (value) =>
  (value || '')
    .trim()
    .replace(/\/(rest|browse|display|spaces|pages|x)(\/.*)?$/i, '')
    .replace(/\/+$/, '');
/** A full address that a person can open. Anything else is left out. */
const link = (value) => (/^https?:\/\/\S+$/i.test((value || '').trim()) ? value.trim() : '');
const list = (value) =>
  String(value || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
const lower = (items) => items.map((x) => x.toLowerCase());

const LEVELS = ['reader', 'editor', 'admin'];

/** Test sign-ins for a laptop that cannot reach the directory: id:password:level[:name], separated by commas. */
function readMockUsers(text) {
  return list(text)
    .map((entry) => {
      const [id = '', password = '', level = 'reader', ...name] = entry.split(':');
      return {
        id: id.trim().toLowerCase(),
        password,
        role: LEVELS.includes(level.trim()) ? level.trim() : 'reader',
        name: name.join(':').trim(),
      };
    })
    .filter((user) => user.id && user.password);
}

function readAuth(env) {
  const get = (name) => env[`RUNBOOK_${name}`] || '';
  const ldap = {
    url: get('LDAP_URL'),
    baseDn: get('LDAP_BASE_DN'),
    domainSuffix: get('LDAP_DOMAIN_SUFFIX'),
    serviceDn: get('LDAP_SERVICE_DN'),
    servicePassword: get('LDAP_SERVICE_PASSWORD'),
    bindTemplate: get('LDAP_BIND_TEMPLATE'),
    searchFilter: get('LDAP_SEARCH_FILTER') || '(sAMAccountName={username})',
    tlsVerify: !/^(0|false|no|off)$/i.test(get('LDAP_TLS_VERIFY')),
    caFile: get('LDAP_CA_FILE') || get('CA_FILE'),
    timeoutMs: Number(get('LDAP_TIMEOUT_MS')) || 10000,
    mockUsers: env.NODE_ENV === 'production' ? [] : readMockUsers(get('LDAP_MOCK_USERS')),
  };
  const passcode = get('PASSCODE');
  const wanted = get('AUTH_MODE').toLowerCase();
  if (wanted && !['ldap', 'passcode', 'off'].includes(wanted))
    throw new Error(`RUNBOOK_AUTH_MODE is "${wanted}". Use ldap, passcode or off.`);
  if (wanted === 'passcode' && !passcode)
    throw new Error('RUNBOOK_AUTH_MODE is passcode, but RUNBOOK_PASSCODE is empty.');
  const automatic = ldap.url || ldap.mockUsers.length ? 'ldap' : passcode ? 'passcode' : 'off';
  const defaultRole = (get('SSO_DEFAULT_ROLE') || 'reader').toLowerCase();
  return {
    mode: wanted || automatic,
    passcode,
    ldap,
    admins: lower(list(get('ADMINS'))),
    adminGroups: list(get('SSO_ADMIN_GROUPS')),
    editorGroups: list(get('SSO_EDITOR_GROUPS')),
    readerGroups: list(get('SSO_READER_GROUPS')),
    defaultRole: LEVELS.includes(defaultRole) ? defaultRole : '', // "none" refuses people who are in no group
    sessionHours: Number(get('SESSION_HOURS')) || 12,
    idleMinutes: Number(get('IDLE_MINUTES')) || 120,
  };
}

export function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT || 4600),
    host: env.HOST || '127.0.0.1',
    dataDir: absolute(env.RUNBOOK_DATA_DIR || 'data'),
    docsDir: absolute(env.RUNBOOK_DOCS_DIR || 'documents'),
    // The address people open. Used for the links in downloaded files. Empty: the address of the download.
    appUrl: link(env.RUNBOOK_APP_URL).replace(/\/+$/, ''),
    speech: !/^(0|false|no|off)$/i.test(env.RUNBOOK_SPEECH || ''), // the microphone buttons
    docsEvery: 5000, // milliseconds between two looks at that folder
    starterDir: absolute('starter-documents'),
    databaseUrl: env.DATABASE_URL || '',
    caFile: env.RUNBOOK_CA_FILE || '', // the company certificate, for Jira, Confluence and the directory
    emailDomain: env.RUNBOOK_EMAIL_DOMAIN || '', // for the Jira e-mail first.last@domain
    auth: readAuth(env),
    // The sites that the steps name. A name with an address becomes a link.
    tools: [
      { pattern: '\\blight ?speed\\b', url: link(env.RUNBOOK_LIGHTSPEED_URL) },
      { pattern: '\\bharness\\b', url: link(env.RUNBOOK_HARNESS_URL) },
      { pattern: '\\bservicenow\\b', url: link(env.RUNBOOK_SERVICENOW_URL) },
    ].filter((t) => t.url),
    jira: {
      base: url(env.JIRA_BASE),
      email: env.JIRA_EMAIL || '',
      token: env.JIRA_PAT || '',
      // Jira Cloud uses basic (e-mail + token). Jira Data Center uses bearer.
      auth: env.JIRA_AUTH || (env.JIRA_EMAIL || /\.atlassian\.net/i.test(env.JIRA_BASE) ? 'basic' : 'bearer'),
      apiVersion: env.JIRA_API_VERSION || '3',
    },
    confluence: {
      base: url(env.CONF_BASE),
      email: env.CONF_EMAIL || '',
      token: env.CONF_PAT || '',
      auth: env.CONF_AUTH || (env.CONF_EMAIL ? 'basic' : 'bearer'),
    },
  };
}
