// Reads the Word files in the documents folder, and reads a file again soon after it is saved in Word.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { importDocument } from './import.js';
import { ROLES } from './roles.js';

const IN_USE = ['EBUSY', 'EPERM', 'EACCES']; // Word is still writing the file

export async function filesIn(dir) {
  const files = await fs.readdir(dir).catch(() => []);
  // Word keeps a hidden "~$name.docx" file next to a document that is open.
  return files.filter((f) => /\.(docx|md|html?)$/i.test(f) && !/^~\$|^readme/i.test(f)).sort();
}

/**
 * Reads the files that changed since they were last read here, and returns how many became a new version.
 * What was read is remembered, so an old file in the folder never replaces a newer one that was uploaded.
 */
export async function loadDocumentsFolder(store, config) {
  let changed = 0;
  for (const file of await filesIn(config.docsDir)) {
    try {
      const buffer = await fs.readFile(path.join(config.docsDir, file));
      const sha = crypto.createHash('sha256').update(buffer).digest('hex');
      const seen = store.get('app', 'documents-folder')?.files || {};
      if (seen[file] === sha) continue;
      const { doc, unchanged } = await importDocument(store, { name: file, buffer, by: 'documents folder' });
      await store.put('app', 'documents-folder', { files: { ...seen, [file]: sha } });
      if (unchanged) continue;
      changed++;
      console.log(`Loaded ${file} as "${ROLES[doc.role]}", ${doc.steps.length} steps.`);
    } catch (e) {
      if (!IN_USE.includes(e.code)) console.error(`Could not load ${file}: ${e.message}`);
    }
  }
  return changed;
}

/** Looks at the folder every few seconds. onChange runs after a document got a new version. */
export function watchDocumentsFolder(store, config, onChange) {
  let before = '';
  let looking = Promise.resolve();
  const look = async () => {
    const files = await filesIn(config.docsDir);
    const stamps = await Promise.all(
      files.map(async (f) => {
        const file = path.join(config.docsDir, f);
        const { mtimeMs, size } = await fs.stat(file).catch(() => ({}));
        // A file that Word still holds is tried again the next time.
        const free = await fs.open(file).then(
          (handle) => handle.close().then(() => true),
          () => false,
        );
        return `${f} ${mtimeMs} ${size} ${free}`;
      }),
    );
    const now = stamps.join('\n');
    if (now === before) return;
    before = now;
    if (await loadDocumentsFolder(store, config)) await onChange();
  };
  const timer = setInterval(() => {
    looking = looking.then(look).catch((e) => console.error(`The documents folder could not be read: ${e.message}`));
  }, config.docsEvery);
  timer.unref();
  store.beforeClose(async () => {
    clearInterval(timer);
    await looking;
  });
}
