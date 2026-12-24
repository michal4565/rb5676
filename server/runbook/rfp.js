// Reads the description of the release ticket (RFP). Its lines look like "Label : value":
//
//   Deployable Service : Self Service Plugin        UAT Cluster : name
//   Release Branch : release/2026_Q4_DEC03          PROD & COB Cluster : name, name
//   UAT Release Date : 25 Nov 2026                  Down time Required : Yes
//   Jira(PR) List :                                 (then one "KEY : title" on each line)
//   Validation after successful deployment :        (then a list)
import { KEY, findKeys } from '../sources/jira.js';

const LABEL_LINE = /^[-*\s]*([^:|]{2,80}?)\s*[:|]\s*(.*)$/;
const TICKET_LINE = new RegExp(`^[-*\\s]*(${KEY.source})\\s*[:–-]?\\s*(.*)$`);
const LIST_ITEM = /^\s*(?:\d+[.)]|[-*•])\s+/;
const LIST_NAME = /^jira.*(list|ids?|tickets?)|^pr list|^(features?|changes|stories)( list)?$/i;
const SERVICES = /^(deployable |impacted |affected )?(services?|applications?)( (name|to be deployed|to deploy)s?)?$/i;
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

/** A link to a ticket becomes its ID: "C-501 (https://.../browse/C-501) : title" -> "C-501 : title" */
const withoutLinks = (text) =>
  String(text || '')
    .replace(/\(https?:\/\/\S+?\/browse\/[A-Z][A-Z0-9_]+-\d+\S*?\)/g, '')
    .replace(/https?:\/\/\S+?\/browse\/([A-Z][A-Z0-9_]+-\d+)[^\s|)]*/g, '$1');

/** The tickets named in some lines, each with its short text: "C-501 : title", "1. C-501 title" or "title (C-501)". */
function ticketsIn(lines) {
  const tickets = [];
  for (const line of lines) {
    const keys = findKeys(line);
    const start = line.replace(LIST_ITEM, '').match(TICKET_LINE);
    const rest = keys.reduce((text, key) => text.replaceAll(key, ' '), line.replace(LIST_ITEM, ''));
    const title = (keys.length === 1 && start ? start[2] : rest)
      .replace(/\(\s*\)|\[\s*\]/g, ' ')
      .replace(/^[\s:|,–-]+|[\s:|,–-]+$/g, '')
      .replace(/\s+/g, ' ');
    // A line without a ticket explains the ticket above it.
    if (!keys.length && tickets.length) tickets.at(-1).notes.push(line);
    for (const key of keys)
      if (!tickets.some((t) => t.key === key))
        tickets.push({ key, title: /[a-z]/i.test(title) ? title : '', notes: [] });
  }
  return tickets;
}

export function readRfp(text) {
  const description = withoutLinks(text);
  const blocks = readBlocks(description);
  const block = (name) => blocks.find((b) => name.test(b.label));
  const value = (name) => block(name)?.value || '';

  // The list of changes. Without a list, every line that starts with a ticket is a change.
  const keysOf = (b) => findKeys([b.value, ...b.lines].join(' ')).length;
  const list = blocks.filter((b) => LIST_NAME.test(b.label) && keysOf(b)).sort((a, b) => keysOf(b) - keysOf(a))[0];
  const lines = description.split('\n').map((l) => l.trim());
  const tickets = ticketsIn(
    list
      ? [list.value, ...list.lines].filter(Boolean)
      : lines.filter((l) => TICKET_LINE.test(l.replace(LIST_ITEM, ''))),
  );
  const services = blocks.find((b) => SERVICES.test(b.label));

  const checks = block(/^validation/i);
  const checkLines = [checks?.value, ...(checks?.lines || [])].filter(Boolean);
  const numbered = checkLines.filter((l) => LIST_ITEM.test(l));

  return {
    // The words of the ticket, for example ["Self Service Plugin"].
    services: (services?.value ? [services.value] : services?.lines || [])
      .flatMap((l) => l.replace(LIST_ITEM, '').split(/[,;&]|\band\b/))
      .map((s) => s.trim())
      .filter((s) => s && !/^(tbd|n\/?a|none|no)$/i.test(s)),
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
