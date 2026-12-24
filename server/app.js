// Joins the parts of the server. Each file in routes/ holds the addresses for one subject.
import path from 'node:path';
import express from 'express';
import { ROOT } from './config.js';
import { docsInUse } from './documents/scope.js';
import { DEFAULT_CATALOG, DEFAULT_SETTINGS } from './catalog.js';
import { watchDocumentsFolder } from './documents/folder.js';
import { refreshPrepared } from './runbook/refresh.js';
import { addAuth } from './auth/routes.js';
import { RunbookView } from './runbook/view.js';
import { addSettingsRoutes } from './routes/settings.js';
import { addDocumentRoutes } from './routes/documents.js';
import { addImportRoutes } from './routes/import.js';
import { addRunbookRoutes } from './routes/runbooks.js';
import { addHistoryRoutes } from './routes/history.js';
import { addDashboardRoutes } from './routes/dashboard.js';
import { addRecentRoutes } from './routes/recent.js';
import { Activity, addUsageRoutes } from './activity.js';

export async function createApp({ store, config }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    next();
  });
  app.get('/healthz', (req, res) => res.json({ ok: true }));

  const api = express.Router();
  app.use('/api', api);
  // Only the app's own pages can send this header, so another website cannot post here.
  api.use((req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) && !req.get('X-Runbook'))
      return res.status(403).json({ error: 'Request blocked: it did not come from the app.' });
    next();
  });
  // Small until somebody has signed in, so a stranger cannot send large files.
  api.use(['/auth', '/people'], express.json({ limit: '10kb' }));
  const readBody = express.json({ limit: '15mb' });

  // What every route file receives.
  const shared = {
    store,
    config,
    activity: new Activity(store),
    settings: () => ({ ...DEFAULT_SETTINGS, ...store.get('app', 'settings') }),
    catalog: () => store.get('app', 'catalog')?.items || DEFAULT_CATALOG,
  };
  /** The procedures in use, with the services each one is for. */
  shared.docs = () => docsInUse(store.list('documents'), shared.catalog());
  shared.view = new RunbookView(shared);
  // After a document changed. The runbooks that are still being prepared then follow.
  shared.documentsChanged = () => refreshPrepared(shared);
  await shared.documentsChanged();
  watchDocumentsFolder(store, config, shared.documentsChanged);

  shared.people = await addAuth(api, shared); // everything below needs a sign-in
  api.use(readBody);
  addSettingsRoutes(api, shared);
  addDocumentRoutes(api, shared);
  addImportRoutes(api, shared);
  addRunbookRoutes(api, shared);
  addHistoryRoutes(api, shared);
  addDashboardRoutes(api, shared);
  addRecentRoutes(api, shared);
  addUsageRoutes(api, shared);
  api.use((req, res) => res.status(404).json({ error: 'Not found' }));

  // The web pages. Every other address gets the same page, which then shows the right screen.
  const pages = path.join(ROOT, 'web', 'dist');
  app.use(express.static(pages, { index: false }));
  app.get('/{*any}', (req, res) => {
    res.sendFile(path.join(pages, 'index.html'), (e) => {
      if (e && !res.headersSent)
        res.status(503).type('text').send('The web pages are not built yet. Run: npm run build');
    });
  });

  // eslint-disable-next-line no-unused-vars -- Express needs all four arguments
  app.use((err, req, res, next) => {
    const expected = err.status || (err.name === 'MulterError' ? 400 : 0);
    if (!expected) console.error(err);
    res
      .status(expected || 500)
      .json({ error: expected ? err.message : 'Something went wrong on the server. See its log.' });
  });
  return app;
}
