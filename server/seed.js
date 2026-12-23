// First start: default settings, the service list, the built-in example procedures,
// and any Word files found in the documents folder.
import fs from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_CATALOG, DEFAULT_SETTINGS } from './catalog.js';
import { docId, importDocument } from './documents/import.js';
import { ROLES } from './documents/roles.js';

async function filesIn(dir) {
  const files = await fs.readdir(dir).catch(() => []);
  // Word keeps a hidden "~$name.docx" file next to a document that is open.
  return files.filter((f) => /\.(docx|md|html?)$/i.test(f) && !/^~\$|^readme/i.test(f)).sort();
}

export async function seed(store, config) {
  if (!store.get('app', 'settings')) await store.put('app', 'settings', DEFAULT_SETTINGS);
  if (!store.get('app', 'catalog')) await store.put('app', 'catalog', { items: DEFAULT_CATALOG });

  for (const file of await filesIn(config.starterDir)) {
    const old = store.get('documents', docId(file));
    if (!old)
      await importDocument(store, {
        name: file,
        buffer: await fs.readFile(path.join(config.starterDir, file)),
        by: 'Built in',
        starter: true,
      });
    // An earlier version showed the file name with its ending.
    else if (old.starter && old.name.endsWith('.md'))
      await store.put('documents', old.id, { ...old, name: old.name.replace(/\.md$/, '') });
  }

  await loadDocumentsFolder(store, config);
}

/** Reads the Word files in the documents folder. Files that did not change are skipped. */
export async function loadDocumentsFolder(store, config) {
  for (const file of await filesIn(config.docsDir)) {
    try {
      const buffer = await fs.readFile(path.join(config.docsDir, file));
      const { doc, unchanged } = await importDocument(store, { name: file, buffer, by: 'documents folder' });
      if (!unchanged) console.log(`Loaded ${file} as "${ROLES[doc.role]}", ${doc.steps.length} steps.`);
    } catch (e) {
      console.error(`Could not load ${file}: ${e.message}`);
    }
  }
}
