// First start: default settings, the service list, the built-in example procedures,
// and any Word files found in the documents folder.
import fs from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_CATALOG, DEFAULT_SETTINGS } from './catalog.js';
import { docId, importDocument } from './documents/import.js';
import { filesIn, loadDocumentsFolder } from './documents/folder.js';

export async function seed(store, config) {
  if (!store.get('app', 'settings')) await store.put('app', 'settings', DEFAULT_SETTINGS);
  if (!store.get('app', 'catalog')) await store.put('app', 'catalog', { items: DEFAULT_CATALOG });

  for (const file of await filesIn(config.starterDir)) {
    const old = store.get('documents', docId(file));
    // An earlier version showed the file name with its ending.
    if (old?.starter && old.name.endsWith('.md'))
      await store.put('documents', old.id, { ...old, name: old.name.replace(/\.md$/, '') });
    // A built-in procedure that is still in use follows the text of the app. An uploaded one is never touched.
    if (!old || (old.starter && !old.archived))
      await importDocument(store, {
        name: file,
        buffer: await fs.readFile(path.join(config.starterDir, file)),
        by: 'Built in',
        starter: true,
      });
  }

  await loadDocumentsFolder(store, config);
}
