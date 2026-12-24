// What a document is used for, and how that is guessed from the file name.
export const ROLES = {
  'pre-deployment': 'Pre-deployment',
  'rhdh-deployment': 'RHDH deployment',
  'service-deployment': 'Service deployment',
  'post-deployment': 'Post-deployment',
  'rhdh-config': 'RHDH config changes',
  'service-config': 'Service config changes',
  'vault-secrets': 'Vault secrets',
  'config-update': 'Config and secret commands (RHDH and services)',
  database: 'Database changes',
  rollback: 'Rollback',
  reference: 'Reference only',
};

export function guessRole(name) {
  const n = name
    .toLowerCase()
    .replace(/\.[a-z]+$/, '')
    .replace(/[^a-z0-9]+/g, ' ');
  if (/roll ?back|back ?out/.test(n)) return 'rollback';
  if (/\b(db|database|schema)\b/.test(n)) return 'database';
  if (/hcv|vault|secret/.test(n)) return 'vault-secrets';
  if (/\bservices?\b.*config/.test(n)) return 'service-config';
  if (/configmap|rhdh.*config/.test(n)) return 'rhdh-config';
  if (/config/.test(n)) return 'config-update';
  if (/\bpre\b/.test(n)) return 'pre-deployment';
  if (/\bpost\b/.test(n)) return 'post-deployment';
  if (/rhdh/.test(n)) return 'rhdh-deployment';
  if (/\bservices?\b.*deploy/.test(n)) return 'service-deployment';
  return 'reference';
}
