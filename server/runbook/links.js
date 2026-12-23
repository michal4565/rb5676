// Makes the names in a step clickable: a Jira ticket opens in Jira, and Lightspeed, Harness and
// ServiceNow open their own site. The addresses come from the .env file. Without an address the text stays text.
import { esc } from '../html.js';

/** The tickets of a release belong to these projects: ABC for ABC-123. */
const projectsOf = (r) =>
  new Set(
    [
      r.jiraKey,
      ...(r.items || []).flatMap((i) => i.jira),
      ...r.targets.flatMap((t) => t.jiras || []),
      ...(r.regression || []),
    ]
      .filter(Boolean)
      .map((key) => key.replace(/-\d+$/, '')),
  );

/** Returns a function that adds the links to a piece of HTML. */
export function linker(release, { jiraBase = '', tools = [] } = {}) {
  const projects = projectsOf(release);
  // Step IDs such as SVC-CFG-12 look like tickets, so only the projects of this release count.
  const names = [
    jiraBase && projects.size && `\\b(?:${[...projects].join('|')})-\\d+\\b`,
    ...tools.map((t) => t.pattern),
  ].filter(Boolean);
  if (!names.length) return (html) => html;
  const wanted = new RegExp(names.join('|'), 'gi');
  const addressOf = (text) =>
    tools.find((t) => new RegExp(`^${t.pattern}$`, 'i').test(text))?.url || `${jiraBase}/browse/${text.toUpperCase()}`;
  const link = (text) => `<a href="${esc(addressOf(text))}" target="_blank" rel="noopener noreferrer">${text}</a>`;

  return (html) => {
    if (!html) return html;
    let inside = 0; // more than 0 inside a link or a command block, where nothing is changed
    return html
      .split(/(<[^>]*>)/)
      .map((piece) => {
        if (/^<(a|pre)\b/i.test(piece)) inside++;
        else if (/^<\/(a|pre)>/i.test(piece)) inside--;
        else if (!inside && !piece.startsWith('<')) return piece.replace(wanted, link);
        return piece;
      })
      .join('');
  };
}
