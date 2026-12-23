// Replaces <NAMES> in the steps with the values of this release.
import { esc } from '../html.js';

/** Values that can fill <PLACEHOLDERS> in the steps. */
export function valuesFor(rb, targetId, catalog, settings, last) {
  const r = rb.release;
  const t = r.targets.find((x) => x.id === targetId);
  const c = catalog.find((x) => x.id === targetId) || {};
  const v = {
    NAMESPACE: settings.namespace,
    CHG: r.changeNumber,
    CHG_NUMBER: r.changeNumber,
    CHANGE_NUMBER: r.changeNumber,
    RFP_ID: r.jiraKey,
    RFP: r.jiraKey,
    RELEASE_NAME: r.title,
    RELEASE_DATE: r.dates?.prod,
    RELEASE_BRANCH: r.branch,
    DEPLOYER: r.deployer,
    SECONDARY_DEPLOYER: r.secondDeployer,
    BACKOUT_OWNER: r.deployer, // some Word documents still use this name
    PROCESS_OWNER: r.processOwner,
  };
  if (t) {
    Object.assign(v, {
      SERVICE_NAME: c.deployment,
      DEPLOYMENT: c.deployment,
      DEPLOYMENT_NAME: c.deployment,
      service: c.build,
      SERVICE: c.build,
      SERVICE_REPO: c.repo,
      CONFIGMAP_NAME: c.configMap,
      VAULT_PATH: c.vaultPath,
      BUILD_NUMBER: t.build,
      BUILD: t.build,
      BRANCH: t.branch,
      JIRA_ID: t.jiras?.[0] || '',
      PREVIOUS_BUILD: last?.(targetId, 'PROD')?.build || '',
    });
  }
  return v;
}

const PH = /&lt;([A-Za-z][\w /.-]{0,60})&gt;/g;
export function fill(html, values) {
  if (!html) return html;
  return html.replace(PH, (m, name) => {
    if (!(name in values)) return `<span class="ph">${m}</span>`;
    return values[name] ? `<span class="ph-ok">${esc(values[name])}</span>` : `<span class="ph-need">${m}</span>`;
  });
}

const HTML_FIELDS = ['where', 'action', 'expected', 'ifNot', 'evidence', 'warning', 'when', 'source', 'note', 'body'];
/** finish: a last change to each text, such as adding links. */
export function fillStep(s, values, finish = (html) => html) {
  const out = { ...s };
  for (const f of HTML_FIELDS) out[f] = finish(fill(s[f], values));
  return out;
}
