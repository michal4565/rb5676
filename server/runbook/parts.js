// Collects what a release contains while the sources are read: the services with their changes, and the warnings.
import { matchName } from '../catalog.js';
import { extractPlugins, newTarget, repoOf } from './analyse.js';

export const unique = (list) => [...new Set(list)];

export class Parts {
  constructor(catalog) {
    this.catalog = catalog;
    this.targets = new Map();
    this.items = [];
    this.warnings = [];
  }

  target(service) {
    if (!this.targets.has(service.id)) this.targets.set(service.id, newTarget(service));
    return this.targets.get(service.id);
  }

  warn(text) {
    if (!this.warnings.includes(text)) this.warnings.push(text);
  }

  /** The service whose repository a pull request belongs to. */
  serviceOfPr(url) {
    return matchName(this.catalog, repoOf(url));
  }

  /** One change of the release, and the services it is in. */
  addItem(item, services, text) {
    this.items.push({ ...item, targets: services.map((s) => s.id) });
    for (const service of services) {
      const t = this.target(service);
      t.jiras = unique([...t.jiras, ...item.jira]);
      const own = item.prs.filter((p) => this.serviceOfPr(p)?.id === service.id);
      t.prs = unique([...t.prs, ...(own.length || services.length > 1 ? own : item.prs)]);
      if (service.kind === 'rhdh') this.addPlugins(t, text);
    }
  }

  addPlugins(target, text) {
    for (const p of extractPlugins(text))
      if (!target.plugins.some((q) => q.package === p.package)) target.plugins.push(p);
  }

  /** Something that a ticket or the page says about one service. */
  addStatement(service, { topic, value, from, text, variables }) {
    const t = this.target(service);
    if (value !== 'no') t.flags[topic] = true;
    t.evidence.push({ from, text, topic, value });
    for (const v of variables) if (!t.variables.some((x) => x.name === v.name)) t.variables.push(v);
  }
}
