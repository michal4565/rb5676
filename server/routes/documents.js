// The procedure documents (Word files) and their pictures.
import multer from 'multer';
import { fail, oneOf } from '../helpers.js';
import { checkDocs } from '../documents/checks.js';
import { importDocument } from '../documents/import.js';
import { ROLES } from '../documents/roles.js';
import { who } from '../auth/routes.js';

const MB = 1024 * 1024;

/** The document without its text, for lists. */
const brief = ({ html, steps, notes, ...d }) => ({
  ...d,
  stepCount: steps.length,
  tbd: steps.filter((s) => s.tbd).length,
  pictures: (html.match(/<img /g) || []).length,
});

export function addDocumentRoutes(api, { store }) {
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 40 * MB, files: 20 } });

  api.get('/documents', (req, res) => {
    const docs = store.list('documents').filter((d) => !d.archived);
    res.json({ documents: docs.map(brief), problems: checkDocs(docs.filter((d) => !d.starter)) });
  });

  api.get('/documents/:id', (req, res) => {
    const doc = store.get('documents', req.params.id) || fail(404, 'Document not found');
    const versions = store
      .list('document-versions')
      .filter((d) => d.id === doc.id)
      .map(brief)
      .sort((a, b) => b.version - a.version);
    res.json({ ...doc, versions });
  });

  api.post('/documents', upload.array('files', 20), async (req, res) => {
    const by = who(req);
    if (!req.files?.length) fail(400, 'Choose at least one Word file.');
    const role = req.body.role ? oneOf(req.body.role, Object.keys(ROLES), 'document type') : undefined;
    const replaced = req.body.replaces
      ? store.get('documents', req.body.replaces) || fail(404, 'The document to replace was not found.')
      : null;
    if (replaced && req.files.length > 1) fail(400, 'Choose one file to replace this document.');
    const results = [];
    for (const file of req.files) {
      const name = Buffer.from(file.originalname, 'latin1').toString('utf8');
      try {
        const { doc, unchanged } = await importDocument(store, {
          name,
          buffer: file.buffer,
          role: role || replaced?.role,
          by,
        });
        if (replaced && replaced.id !== doc.id)
          await store.put('documents', replaced.id, { ...replaced, archived: true });
        results.push({ ...brief(doc), name, ok: true, unchanged });
      } catch (e) {
        if (!e.status) console.error(`Could not read ${name}: ${e.message}`);
        results.push({
          name,
          ok: false,
          error: e.status
            ? e.message
            : 'This file could not be read. Open it in Word, save it as .docx, and try again.',
        });
      }
    }
    res.json(results);
  });

  api.patch('/documents/:id', async (req, res) => {
    who(req);
    const doc = await store.update('documents', req.params.id, (d) => {
      if (req.body.role) d.role = oneOf(req.body.role, Object.keys(ROLES), 'document type');
      if ('archived' in req.body) d.archived = !!req.body.archived;
    });
    res.json(brief(doc));
  });

  api.get('/assets/:id', async (req, res) => {
    if (!/^[0-9a-f]{40}$/.test(req.params.id)) fail(404, 'Not found');
    const picture = (await store.getAsset(req.params.id)) || fail(404, 'Not found');
    res.set('Cache-Control', 'private, max-age=31536000, immutable').type(picture.type).send(picture.data);
  });
}
