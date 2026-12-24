// Reads the Word files in the documents folder, and reads a file again soon after it is saved in Word.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { docId, importDocument } from './import.js';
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
  let changed = await forgetRemoved(store, config);
  for (const file of await filesIn(config.docsDir)) {
    try {
      const buffer = await fs.readFile(path.join(config.docsDir, file));
      const sha = crypto.createHash('sha256').update(buffer).digest('hex');
      const seen = store.get('app', 'documents-folder')?.files || {};
      if (seen[file] === sha) continue;
      const { doc, unchanged } = await importDocument(store, { name: file, buffer, by: 'documents folder' });
      await store.put('app', 'documents-folder', { dir: config.docsDir, files: { ...seen, [file]: sha } });
      if (unchanged) continue;
      changed++;
      console.log(`Loaded ${file} as "${ROLES[doc.role]}", ${doc.steps.length} steps.`);
    } catch (e) {
      if (!IN_USE.includes(e.code)) console.error(`Could not load ${file}: ${e.message}`);
    }
  }
  return changed;
}

/**
 * A file that was taken out of the folder is no longer used. Its text is kept, and it is used again when the
 * file comes back. Nothing happens when the folder itself cannot be reached, or when it is another folder.
 */
async function forgetRemoved(store, config) {
  const { dir, files = {} } = store.get('app', 'documents-folder') || {};
  if (dir !== config.docsDir) {
    await store.put('app', 'documents-folder', { dir: config.docsDir, files });
    return 0;
  }
  const isGone = async () => {
    const there = await fs.readdir(config.docsDir).catch(() => null);
    return there ? Object.keys(files).filter((f) => !there.includes(f)) : [];
  };
  if (!(await isGone()).length) return 0;
  // Word takes a file away for a moment while it saves, so look twice.
  await new Promise((done) => setTimeout(done, Math.min(config.docsEvery, 2000)));
  let removed = 0;
  const left = { ...files };
  for (const file of await isGone()) {
    const doc = store.get('documents', docId(file));
    // A newer version that was uploaded in the app stays.
    if (doc && !doc.archived && doc.sha === files[file]) {
      await store.put('documents', doc.id, { ...doc, archived: true });
      console.log(`${file} was taken out of the documents folder, so it is no longer used.`);
      removed++;
    }
    delete left[file];
  }
  await store.put('app', 'documents-folder', { dir, files: left });
  return removed;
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
