// Steps typed in the app become a Word file in the documents folder. From then on it is a procedure like
// any other: it can be opened and changed in Word, and the app reads it again.
import fs from 'node:fs/promises';
import path from 'node:path';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { fail, list, str } from '../helpers.js';
import { redact } from '../redact.js';
import { importDocument } from './import.js';
import { ROLES } from './roles.js';

const FIELDS = [
  ['where', 'Where'],
  ['action', 'Do'],
  ['expected', 'Expected'],
  ['ifNot', 'If not'],
];
const safe = (value, max) => redact(str(value, max)).text;

export function cleanSteps(sent) {
  const steps = list(sent)
    .slice(0, 60)
    .map((s) => ({
      title: safe(s.title, 200).replace(/\s+/g, ' '),
      ...Object.fromEntries(FIELDS.map(([key]) => [key, safe(s[key], 4000)])),
    }))
    .filter((s) => Object.values(s).some(Boolean));
  if (!steps.length) fail(400, 'Write at least one step.');
  steps.forEach((s, i) => {
    if (!s.title) fail(400, `Give step ${i + 1} a title.`);
    if (!s.action) fail(400, `Write what to do in step ${i + 1}.`);
  });
  return steps;
}

const lines = (text) => text.split('\n').map((line, i) => new TextRun({ text: line, break: i ? 1 : 0 }));

function toWordFile(title, steps) {
  const children = [new Paragraph({ text: title, heading: HeadingLevel.HEADING_1 })];
  steps.forEach((s, i) => {
    const id = `OWN-${String(i + 1).padStart(2, '0')}`;
    children.push(new Paragraph({ text: `STEP ${id} — ${s.title}`, heading: HeadingLevel.HEADING_3 }));
    for (const [key, label] of FIELDS)
      if (s[key])
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            children: [new TextRun({ text: `${label}: `, bold: true }), ...lines(s[key])],
          }),
        );
  });
  return Packer.toBuffer(new Document({ creator: 'Orion Runbook', title, sections: [{ children }] }));
}

/** old is the document whose steps are changed. For new steps, services is a list of the catalog, or empty for all. */
export async function writeProcedure(store, config, { role, steps: sent, by, services = [], old }) {
  const steps = cleanSteps(sent);
  const title = [...services.map((s) => s.name), ROLES[role]].join(' - ');
  const name = old?.name || `${title.replace(/[\\/:*?"<>|]/g, ' ')} - written in the app.docx`;
  const buffer = await toWordFile(old?.title || title, steps);
  const chosen = old ? {} : { role, services: services.map((s) => s.id) };
  const { doc } = await importDocument(store, { name, buffer, by, ...chosen });
  await fs.mkdir(config.docsDir, { recursive: true });
  await fs.writeFile(path.join(config.docsDir, name), buffer);
  // Kept, so the steps can be changed in the app too. A change made in Word takes over from this.
  return store.update('documents', doc.id, (d) => {
    d.written = steps;
  });
}
