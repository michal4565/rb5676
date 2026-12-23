// Writes the whole app into one text file, ALL_APP_CODE.txt, to carry it to another computer.
// On the other computer, recreate-app.sh turns that file back into folders and files.
//
//   npm run all-code                 the whole app
//   npm run all-code -- --changed    only what changed since the last time this was run
//   npm run all-code -- --check      only show the names, write nothing
//
// Never included: .env, data/, your Word files, node_modules/ and web/dist/.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = 'ALL_APP_CODE.txt';
const STATE = '.handoff-state.json'; // the fingerprint of every file at the last run

const SKIP_FOLDERS = ['node_modules', 'web/dist', 'data'];
const SKIP_FILES = [OUTPUT, 'recreate-app.sh', STATE];
// Files in the root that start with a dot are only included when they are named here.
const DOT_FILES = ['.env.example', '.gitignore', '.gitattributes', '.dockerignore', '.prettierrc', '.prettierignore'];

const option = (name) => process.argv.includes(name);

function belongsToApp(file) {
  if (SKIP_FILES.includes(file)) return false;
  if (file.startsWith('documents/')) return file === 'documents/README.md';
  if (path.basename(file).startsWith('.')) return DOT_FILES.includes(file);
  return true;
}

function listFiles(folder = '') {
  return fs.readdirSync(path.join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const name = folder ? `${folder}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return entry.name.startsWith('.') || SKIP_FOLDERS.includes(name) ? [] : listFiles(name);
    return entry.isFile() && belongsToApp(name) ? [name] : [];
  });
}

function readText(file) {
  const bytes = fs.readFileSync(path.join(root, file));
  if (bytes.includes(0)) throw new Error(`${file} is not a text file, so it cannot be put in ${OUTPUT}.`);
  const text = bytes.toString('utf8').replace(/\r\n/g, '\n');
  return text.endsWith('\n') ? text : `${text}\n`;
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, STATE), 'utf8'));
  } catch {
    return {}; // the first run
  }
}

const texts = new Map(
  listFiles()
    .sort()
    .map((file) => [file, readText(file)]),
);
const hashes = Object.fromEntries(
  [...texts].map(([file, text]) => [file, crypto.createHash('sha256').update(text).digest('hex')]),
);
const before = option('--changed') ? readState() : {};
const changed = [...texts.keys()].filter((file) => before[file] !== hashes[file]);
const removed = Object.keys(before).filter((file) => !hashes[file]);

for (const file of changed) console.log(`  /${file}`);
for (const file of removed) console.log(`  /${file}  (no longer part of the app)`);

if (option('--check')) {
  console.log(`${changed.length} files. Nothing was written.`);
} else {
  const parts = changed.map((file) => `/${file}\n${texts.get(file)}\n`);
  if (removed.length) parts.push(`/_REMOVED.txt\n${removed.map((file) => `/${file}`).join('\n')}\n\n`);
  fs.writeFileSync(path.join(root, OUTPUT), parts.join(''));
  fs.writeFileSync(path.join(root, STATE), `${JSON.stringify(hashes, null, 1)}\n`);
  console.log(`${OUTPUT} written: ${changed.length} files.`);
}
