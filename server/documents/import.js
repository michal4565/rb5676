// Saves one uploaded document: reads it, finds its steps, keeps the version before it.
import path from 'node:path';
import crypto from 'node:crypto';
import { redact } from '../redact.js';
import { ROLES, guessRole } from './roles.js';
import { toHtml } from './to-html.js';
import { parseSteps } from './steps.js';

export const docId = (name) =>
  path
    .basename(name)
    .toLowerCase()
    .replace(/\.[a-z]+$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80) || 'document';

export async function importDocument(store, { name, buffer, role, by, starter = false }) {
  const id = docId(name);
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const old = store.get('documents', id);
  if (old && old.sha === sha && !old.archived) return { doc: old, unchanged: true };
  let lostPictures = 0;
  const raw = await toHtml(
    name,
    buffer,
    (b, t) => store.putAsset(b, t),
    () => {
      lostPictures++;
    },
  );
  const { text: html, count } = redact(raw);
  const prefix =
    id
      .split('-')
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 4) || 'DOC';
  const { title, steps, notes, mode } = parseSteps(html, prefix);
  if (!steps.length && !notes.length)
    throw Object.assign(new Error('No readable text was found in this file.'), { status: 400 });
  const doc = {
    id,
    name: starter ? path.parse(name).name : path.basename(name),
    title: title || path.basename(name),
    role: role || old?.role || guessRole(name),
    version: (old?.version || 0) + 1,
    sha,
    uploadedAt: new Date().toISOString(),
    uploadedBy: by || 'system',
    starter,
    archived: false,
    removedSecrets: count,
    lostPictures,
    mode,
    html,
    steps,
    notes,
  };
  if (!ROLES[doc.role]) throw Object.assign(new Error('Unknown document type'), { status: 400 });
  if (old) await store.put('document-versions', `${id}.v${old.version}`, old);
  await store.put('documents', id, doc);
  if (!starter && doc.role !== 'reference') {
    // A real document replaces the starter of the same type.
    for (const d of store.list('documents'))
      if (d.starter && d.role === doc.role && d.id !== id) await store.put('documents', d.id, { ...d, archived: true });
  }
  return { doc, unchanged: false };
}
