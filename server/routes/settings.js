// What the pages need at start, the settings, and the list of services.
import {
  DEPLOY_STATUS,
  ENVS,
  OUTCOME,
  RUNBOOK_STATUS,
  SIGN_STATUS,
  STEP_STATUS,
  fail,
  list,
  oneOf,
  str,
} from '../helpers.js';
import { docId } from '../documents/import.js';
import { ROLES } from '../documents/roles.js';
import { redact } from '../redact.js';
import { who } from '../auth/routes.js';

const clean = (value, max) => redact(str(value, max)).text;

export function addSettingsRoutes(api, { store, config, settings, catalog }) {
  api.get('/status', (req, res) =>
    res.json({
      storage: store.status(),
      jira: !!(config.jira.base && config.jira.token),
      confluence: !!(config.confluence.base && config.confluence.token),
      roles: ROLES,
      labels: {
        step: STEP_STATUS,
        deploy: DEPLOY_STATUS,
        runbook: RUNBOOK_STATUS,
        sign: SIGN_STATUS,
        outcome: OUTCOME,
      },
      envs: ENVS,
    }),
  );

  api.get('/settings', (req, res) => res.json(settings()));
  api.put('/settings', async (req, res) => {
    who(req);
    const b = req.body;
    const s = settings();
    for (const key of ['namespace', 'processOwner', 'backoutOwner', 'commsChannel'])
      if (key in b) s[key] = clean(b[key], 200);
    if (s.namespace && !/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(s.namespace))
      fail(400, 'A namespace may only have small letters, numbers and "-".');
    if (b.deployOrder) s.deployOrder = oneOf(b.deployOrder, ['services-first', 'rhdh-first'], 'order');
    if (Array.isArray(b.signoffs))
      s.signoffs = [...new Set(b.signoffs.map((x) => str(x, 60)).filter(Boolean))].slice(0, 12);
    res.json(await store.put('app', 'settings', s));
  });

  api.get('/catalog', (req, res) => res.json(catalog()));
  api.put('/catalog', async (req, res) => {
    who(req);
    if (!Array.isArray(req.body)) fail(400, 'Send a list of services.');
    const items = req.body.map((c) => {
      const name = str(c.name, 80) || fail(400, 'Every service needs a name.');
      const item = {
        id: docId(str(c.id, 60) || name),
        name,
        kind: oneOf(c.kind, ['rhdh', 'service'], 'kind'),
        manual: !!c.manual,
      };
      for (const key of ['build', 'deployment', 'repo', 'configMap', 'configTemplate', 'vaultPath', 'notes'])
        item[key] = clean(c[key], 400);
      for (const key of ['aliases', 'dependsOn'])
        item[key] = list(c[key])
          .map((x) => str(x, 80))
          .filter(Boolean);
      return item;
    });
    if (new Set(items.map((i) => i.id)).size !== items.length) fail(400, 'Two services have the same name.');
    await store.put('app', 'catalog', { items });
    res.json(items);
  });
}
