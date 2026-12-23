// Reads the description of the release ticket (RFP). Its lines look like "Label : value":
//
//   Deployable Service : Self Service Plugin        UAT Cluster : name
//   Release Branch : release/2026_Q4_DEC03          PROD & COB Cluster : name, name
//   UAT Release Date : 25 Nov 2026                  Down time Required : Yes
//   Jira(PR) List :                                 (then one "KEY : title" on each line)
//   Validation after successful deployment :        (then a list)
import { KEY } from '../sources/jira.js';

const LABEL_LINE = /^[-*\s]*([^:|]{2,80}?)\s*[:|]\s*(.*)$/;
const TICKET_LINE = new RegExp(`^[-*\\s]*(${KEY.source})\\s*[:–-]?\\s*(.*)$`);
const LIST_ITEM = /^\s*(?:\d+[.)]|[-*•])\s+/;
const IS_YES = /^(yes|y|true|required|needed)\b/i;

/** Splits the description into [{ label, value, lines }]. "lines" are the lines below the label, up to the next label. */
export function readBlocks(description) {
  const blocks = [];
  for (const line of String(description || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)) {
    const isTicket = TICKET_LINE.test(line);
    const label = !isTicket && !LIST_ITEM.test(line) && line.match(LABEL_LINE);
    if (label) blocks.push({ label: label[1].trim(), value: label[2].trim(), lines: [] });
    else blocks.at(-1)?.lines.push(line);
  }
  return blocks;
}

export function readRfp(description) {
  const blocks = readBlocks(description);
  const block = (name) => blocks.find((b) => name.test(b.label));
  const value = (name) => block(name)?.value || '';

  const tickets = [];
  for (const line of block(/^jira.*list|^pr list/i)?.lines || []) {
    const m = line.match(TICKET_LINE);
    if (m && !tickets.some((t) => t.key === m[1])) tickets.push({ key: m[1], title: m[2].trim() });
  }

  const checks = block(/^validation/i);
  const checkLines = [checks?.value, ...(checks?.lines || [])].filter(Boolean);
  const numbered = checkLines.filter((l) => LIST_ITEM.test(l));

  return {
    // The words of the ticket, for example ["Self Service Plugin"].
    services: value(/^deployable services?$/i)
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean),
    branch: value(/^release branch$/i),
    downtime: IS_YES.test(value(/^down ?time/i)),
    overview: value(/^overview$/i),
    clusters: blocks
      .filter((b) => /\bclusters?$/i.test(b.label) && b.value)
      .map((b) => ({ env: b.label.replace(/\s*clusters?$/i, ''), value: b.value })),
    tickets,
    validation: (numbered.length ? numbered : checkLines).map((l) => l.replace(LIST_ITEM, '').trim()),
  };
}
