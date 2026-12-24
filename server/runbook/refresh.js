// Keeps runbooks up to date with the Word documents.
import { log, now } from '../helpers.js';
import { changedDocuments, generate } from './generate.js';

/** Builds the steps again. Steps that are still there keep their status, comment and pictures. */
export function rebuild(rb, release, { docs, catalog }) {
  Object.assign(rb, generate({ draft: release, docs: docs(), catalog: catalog(), previous: rb }), { release });
}

/**
 * Runs after a document changed. A runbook that is still being prepared takes the new text by itself.
 * After the deployment has started, the steps never change under the hands of the deployer: that runbook
 * shows "Newer procedures are available" and waits for a click.
 */
export async function refreshPrepared(shared) {
  const { store, docs, catalog } = shared;
  for (const { id } of store.list('runbooks').filter((rb) => rb.status === 'preparing')) {
    const rb = store.get('runbooks', id);
    const fresh = generate({ draft: rb.release, docs: docs(), catalog: catalog() });
    if (!changedDocuments(rb, fresh).length) continue;
    await store.update('runbooks', id, (current) => {
      if (current.status !== 'preparing') return;
      rebuild(current, current.release, shared);
      log(current, 'Orion Runbook', 'Took over the changed Word documents');
      current.updatedAt = now();
    });
  }
}
