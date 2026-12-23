// The figures of the Dashboard page. Nothing is stored for it: everything is worked out from the
// recorded PROD deployments, so the page grows by itself with every release.
import { GOOD, now } from '../helpers.js';

/** The month of a deployment, in the time zone of its runbook. */
const monthOf = (h) => (h.day || h.at).slice(0, 7);

/** The last months, oldest first, such as ['2026-11', '2026-12']. */
export function lastMonths(count, today = now()) {
  const [year, month] = today.split('-').map(Number);
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(year, month - count + i, 1)).toISOString().slice(0, 7),
  );
}

/** history: what view.history() returns. One release is one change number, or one runbook without a change number. */
export function dashboardOf(history, months) {
  const inPeriod = history.filter((h) => h.env === 'PROD' && months.includes(monthOf(h)));
  const noResults = () => months.map(() => ({ good: 0, bad: 0 }));
  const services = new Map();
  const releases = new Map();
  for (const h of inPeriod) {
    const kind = GOOD.includes(h.status) ? 'good' : 'bad';
    const month = months.indexOf(monthOf(h));
    if (!services.has(h.targetId))
      services.set(h.targetId, { id: h.targetId, name: h.name, good: 0, bad: 0, months: noResults() });
    const service = services.get(h.targetId);
    service[kind] += 1;
    service.months[month][kind] += 1;

    const key = h.changeNumber || h.runbookId;
    if (!key) continue;
    // A release belongs to the month in which it started, and it is bad when one part of it is bad.
    const release = releases.get(key) || { month, kind };
    releases.set(key, { month: Math.min(release.month, month), kind: release.kind === 'bad' ? 'bad' : kind });
  }
  const perMonth = noResults();
  for (const { month, kind } of releases.values()) perMonth[month][kind] += 1;
  const good = inPeriod.filter((h) => GOOD.includes(h.status)).length;
  return {
    months,
    releases: releases.size,
    deployments: inPeriod.length,
    good,
    bad: inPeriod.length - good,
    perMonth,
    services: [...services.values()].sort((a, b) => b.good + b.bad - (a.good + a.bad) || a.name.localeCompare(b.name)),
  };
}

export function addDashboardRoutes(api, { store, view }) {
  api.get('/dashboard', (req, res) => {
    const count = [6, 12, 24].includes(Number(req.query.months)) ? Number(req.query.months) : 12;
    const today = now().slice(0, 10);
    const open = store.list('runbooks').filter((rb) => rb.status !== 'closed');
    const history = view.history();
    const first = history.findLast((h) => h.env === 'PROD');
    // No empty months before the first deployment, but always at least half a year.
    const months = lastMonths(count).filter(
      (month, i, all) => (first && month >= monthOf(first)) || i >= all.length - 6,
    );
    res.json({
      ...dashboardOf(history, months),
      open: open.length,
      next: open
        .filter((rb) => rb.release.dates.prod >= today)
        .sort((a, b) => (a.release.dates.prod < b.release.dates.prod ? -1 : 1))
        .slice(0, 5)
        .map((rb) => view.row(rb)),
    });
  });
}
