// Reads one release from Jira and Confluence and returns a proposal. Nothing is saved here.
import { fail, str } from '../helpers.js';
import { fetchMany, fetchRelease, normaliseIssue } from '../sources/jira.js';
import { signInToJira } from '../sources/jira-email.js';
import { fetchPage, pageFromText, readPage } from '../sources/confluence.js';
import { buildDraft } from '../runbook/draft.js';
import { redactDeep } from '../redact.js';
import { remember } from './recent.js';

/** Several Jira answers may be pasted one after another. */
function parsePastedJira(text, rootKey) {
  let issues;
  try {
    const json = JSON.parse(text);
    issues = Array.isArray(json) ? json : json.issues || [json];
  } catch {
    try {
      issues = JSON.parse(`[${text.trim().replace(/\}\s*\n+\s*\{/g, '},{')}]`);
    } catch {
      fail(400, 'The pasted Jira text is not complete JSON.');
    }
  }
  const all = issues.map(normaliseIssue);
  const root = all.find((i) => i.key === rootKey) || all[0];
  return { root, issues: all.filter((i) => i !== root), warnings: [] };
}

async function readConfluence(b, config, warnings) {
  const page = b.confluenceText?.trim()
    ? pageFromText(b.confluenceText)
    : await fetchPage(config.confluence, b.confluenceUrl);
  const query = str(b.query, 200);
  const found = readPage(page, { query, endText: str(b.endText, 200), sectionId: str(b.sectionId, 20) });
  if (found.section && found.matches.length > 1)
    warnings.push(
      `${found.matches.length} parts of the page match. "${found.section.title}" is used. Choose another one if this is wrong.`,
    );
  return { page: { id: page.id, title: page.title, version: page.version }, ...found };
}

export function addImportRoutes(api, { store, config, settings, catalog }) {
  api.post('/import', async (req, res) => {
    const b = req.body || {};
    const errors = [];
    const warnings = [];
    /** One source failing must not stop the other one. */
    const attempt = async (source, read) => {
      try {
        return await read();
      } catch (e) {
        if (!e.status) console.error(e);
        errors.push({ source, message: e.status ? e.message : `The ${source} data could not be read.` });
        return null;
      }
    };

    let conf = null;
    if (str(b.confluenceText, 10) || str(b.confluenceUrl)) {
      conf = await attempt('Confluence', () => readConfluence(b, config, warnings));
      if (conf && !conf.section) {
        const message = b.query
          ? `"${str(b.query, 200)}" was not found on the page. Choose a part from the list.`
          : 'Choose which part of the page holds this release.';
        errors.push({ source: 'Confluence', message });
      }
    }

    let jira = null;
    let account = {}; // set when Jira accepted the e-mail
    const signIn = async () => (account = await signInToJira(store, config.jira, str(b.jiraEmail, 200)));
    const rootKey = str(b.jiraKey).toUpperCase();
    const keysOnPage = [...new Set(conf?.release?.items.flatMap((i) => i.jira) || [])];
    if (b.jiraText?.trim()) jira = await attempt('Jira', async () => parsePastedJira(b.jiraText, rootKey));
    else if (rootKey) jira = await attempt('Jira', async () => fetchRelease(await signIn(), rootKey));
    else if (keysOnPage.length && config.jira.token)
      jira = await attempt('Jira', async () => ({ root: null, ...(await fetchMany(await signIn(), keysOnPage)) }));
    warnings.push(...(jira?.warnings || []));
    if (rootKey && conf?.release && !jira?.root)
      warnings.push(
        `${rootKey} could not be read, so this comes from the Confluence page only. Check every service, or read the ticket again.`,
      );

    // Remembered even when something failed, so a small mistake can be corrected without typing it all again.
    await remember(store, req.user, b, jira?.root?.summary || conf?.section?.title);

    const sections = conf?.sections || [];
    if (!conf?.release && !jira) return res.json({ draft: null, sections, errors, warnings, jiraEmail: account.email });

    const safe = redactDeep({ jira, conf });
    if (safe.count)
      warnings.push(
        `${safe.count} possible ${safe.count > 1 ? 'passwords or tokens were' : 'password or token was'} removed. Tell the owner to take it out of Jira or Confluence and change it.`,
      );
    const { warnings: found, ...draft } = buildDraft({ ...safe.value, catalog: catalog(), settings: settings() });
    res.json({
      draft,
      sections,
      matches: conf?.matches || [],
      sectionId: conf?.section?.id,
      sectionText: safe.value.conf?.section?.text || '',
      errors,
      jiraEmail: account.email,
      warnings: [...warnings, ...found],
    });
  });
}
