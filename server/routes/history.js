// Every recorded deployment, from runbooks and added by hand.
import crypto from 'node:crypto';
import { ENVS, changeNumber, dateOrEmpty, fail, now, oneOf, str } from '../helpers.js';
import { redact } from '../redact.js';
import { who } from '../auth/routes.js';

export function addHistoryRoutes(api, { store, catalog, view, activity }) {
  api.get('/history', (req, res) => res.json(view.history()));

  api.post('/history', async (req, res) => {
    const by = who(req);
    const b = req.body;
    if (!catalog().some((c) => c.id === b.targetId)) fail(400, 'Choose a service.');
    const day = dateOrEmpty(b.date) || fail(400, 'Enter the date.');
    if (day > now().slice(0, 10)) fail(400, 'The date is in the future.');
    const entry = {
      id: crypto.randomUUID(),
      targetId: b.targetId,
      env: oneOf(b.env, ENVS, 'environment'),
      build: str(b.build, 60) || fail(400, 'Enter the build number.'),
      status: oneOf(b.status, ['success', 'issues', 'failed', 'rolled-back'], 'result'),
      changeNumber: changeNumber(b.changeNumber),
      note: redact(str(b.note, 1000)).text,
      by,
      at: `${day}T00:00:00.000Z`,
    };
    await store.put('history', entry.id, entry);
    activity.record(req.user, 'history', `Added ${entry.targetId} build ${entry.build} in ${entry.env}`, '/history');
    res.status(201).json(entry);
  });
}
