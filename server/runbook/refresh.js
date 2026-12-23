// Keeps runbooks up to date with the Word documents.
import { log, now } from '../helpers.js';
import { generate } from './generate.js';

/** Builds the steps again. Steps that are still there keep their status, comment and pictures. */
export function rebuild(rb, release, { store, catalog }) {
  const docs = store.list('documents');
  Object.assign(rb, generate({ draft: release, docs, catalog: catalog(), previous: rb }), { release });
}

const versions = (documents) =>
  documents
    .map((d) => `${d.id} ${d.version}`)
    .sort()
    .join();

/**
 * Runs after a document changed. A runbook that is still being prepared takes the new text by itself.
 * After the deployment has started, the steps never change under the hands of the deployer: that runbook
 * shows "Newer procedures are available" and waits for a click.
 */
export async function refreshPrepared(shared) {
  const { store, catalog } = shared;
  for (const { id } of store.list('runbooks').filter((rb) => rb.status === 'preparing')) {
    const rb = store.get('runbooks', id);
    const { documents } = generate({ draft: rb.release, docs: store.list('documents'), catalog: catalog() });
    if (versions(documents) === versions(rb.documents)) continue;
    await store.update('runbooks', id, (current) => {
      if (current.status !== 'preparing') return;
      rebuild(current, current.release, shared);
      log(current, 'Orion Runbook', 'Took over the newest text and pictures of the Word documents');
      current.updatedAt = now();
    });
  }
}
