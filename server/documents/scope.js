// Which services a document is for. The file name says it: "CIMS-Deployment.docx" is only for the CIMS Service,
// "Service-Deployment.docx" is for every service. It is worked out again each time from the list of services,
// so adding, renaming or removing a service needs no change to the documents. A person can always choose otherwise.
import { fail, list } from '../helpers.js';
import { takeServices } from '../catalog.js';
import { guessRole } from './roles.js';

// Words that say nothing about a service. Any other word before "service" is taken as the name of one.
const COMMON = new Set(
  (
    'a all and any app application backend change changes cob config configmap configuration deploy deploying ' +
    'deployment deployments dev each every final for guide harness hcv how in instruction instructions its k8s ' +
    'kubernetes micro my new note notes ocp of old only openshift or orion our plan post pre procedure procedures prod ' +
    'production release restart rhdh rollback runbook secret secrets service special extra additional step steps team ' +
    'the this to uat update updates updating vault version with your draft copy doc document documentation'
  ).split(' '),
);
const isCommon = (word) => word.length < 3 || COMMON.has(word) || /^v?\d+$/.test(word);
const DEPLOY = /\b(deploy\w*|release|install\w*|upgrade|roll ?out)\b/;

/** "OneApprovalDeployment_v2.docx" -> "One Approval Deployment v2" */
const words = (name) =>
  name
    .replace(/\.[a-z]+$/i, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .replace(/service now/gi, 'servicenow')
    .replace(/config map/gi, 'configmap')
    .replace(/open shift/gi, 'openshift');

/** What a file name tells: { role, services: [ids], unknown: 'billing' or '', adds } */
export function readName(name, catalog) {
  const text = words(name);
  const adds = /\b(special|extra|additional)\b/i.test(text);
  const { found, rest } = takeServices(catalog, text);
  const left = rest.split(' ').filter(Boolean);
  const isAboutBoth = found.some((s) => s.kind === 'rhdh') && (found.length > 1 || left.includes('service'));

  if (!found.length || isAboutBoth) {
    let role = guessRole(name);
    const at = left.indexOf('service');
    let unknown = /^service-/.test(role) && at > 0 && !isCommon(left[at - 1]) ? left[at - 1] : '';
    if (role === 'reference' && !isAboutBoth && DEPLOY.test(rest)) {
      unknown = left.find((w) => !isCommon(w)) || '';
      if (unknown) role = 'service-deployment';
    }
    return { role, services: [], unknown, adds };
  }

  const kind = found[0].kind === 'rhdh' ? 'rhdh' : 'service';
  const guess = guessRole(rest);
  const isConfig = /\bconfig/.test(rest);
  let role = guess;
  if (isConfig && guess === 'vault-secrets') role = kind === 'rhdh' ? 'config-update' : 'service-config';
  else if (isConfig && /config/.test(guess)) role = `${kind}-config`;
  else if (/^(reference|.*-deployment)$/.test(guess) && !/^(pre|post)-/.test(guess))
    // Only the name of the service, such as "OneApproval.docx", also means: how to deploy it.
    role = DEPLOY.test(rest) || left.every(isCommon) ? `${kind}-deployment` : 'reference';
  return { role, services: found.map((s) => s.id), unknown: '', adds };
}

/** The document with what it is used for today. What a person chose goes before what the name says. */
export function resolveDoc(doc, catalog) {
  if (doc.starter) return { ...doc, services: [], unknown: '', adds: false };
  const read = readName(doc.name, catalog);
  const role = doc.autoRole ? read.role : doc.role;
  const isChosen = Array.isArray(doc.services);
  const chosen = isChosen ? doc.services.filter((id) => catalog.some((s) => s.id === id)) : [];
  // The chosen service was removed from the list. The document must not become one for all services.
  const removed = isChosen && doc.services.length && !chosen.length ? doc.services[0] : '';
  return {
    ...doc,
    role,
    services: /^(rhdh-|reference)/.test(role) ? [] : isChosen ? chosen : read.services,
    unknown: /^(rhdh-|reference)/.test(role) ? '' : isChosen ? removed : read.unknown,
    adds: doc.adds ?? read.adds,
  };
}

const isGeneral = (d) => !d.services?.length && !d.unknown;

/** The documents in use. A built-in example steps back when there is a real document for all services. */
export function docsInUse(all, catalog) {
  const docs = all.filter((d) => !d.archived).map((d) => resolveDoc(d, catalog));
  const own = new Set(docs.filter((d) => !d.starter && isGeneral(d)).map((d) => d.role));
  return docs.filter((d) => !d.starter || !own.has(d.role));
}

/**
 * Finds the documents for a piece of work.
 * forTarget: a document of the service itself is used in place of the general one, or after it when it only adds steps.
 * forRelease: checks and rollback are done once, so the general steps come first, then those of each deployed service.
 */
export function chooser(docs) {
  const using = (role) => docs.filter((d) => d.role === role && !d.archived && !d.unknown);
  const isFor = (d, target) => !!d.services?.includes(target.id);
  return {
    forTarget(role, target) {
      const own = using(role).filter((d) => isFor(d, target));
      const inPlace = own.filter((d) => !d.adds);
      return [...(inPlace.length ? inPlace : using(role).filter(isGeneral)), ...own.filter((d) => d.adds)];
    },
    forRelease: (role, targets) =>
      using(role)
        .filter((d) => isGeneral(d) || targets.some((t) => isFor(d, t)))
        .sort((a, b) => isGeneral(b) - isGeneral(a)),
    /** False when a service of this release has no steps, neither general nor its own. */
    covers: (role, targets) =>
      using(role).some(isGeneral) ||
      (targets.length > 0 && targets.every((t) => using(role).some((d) => isFor(d, t)))),
  };
}

/** A list of services sent by the browser. An empty list means: all services. */
export function cleanServices(sent, catalog) {
  const ids = [...new Set(list(sent).map(String))];
  if (ids.some((id) => !catalog.some((c) => c.id === id))) fail(400, 'Choose a service from the list.');
  return ids;
}
