// Keeps a record of who used the app, when, and what they did. Administrators see it on the Usage page.
// All events of one day are saved together, as the record activity/2026-12-22.
import { ROLES } from './auth/people.js';

const HOUR = 60 * 60 * 1000;
export const AREAS = {
  'sign-in': 'Sign-in',
  refused: 'Refused sign-in',
  view: 'Opened',
  runbook: 'Runbook',
  procedure: 'Procedure',
  history: 'Deployment history',
  settings: 'Settings',
};

/** The date on this server, such as 2026-12-22. */
const dayOf = (date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
const daysAgo = (days) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return dayOf(date);
};
const personKey = (e) => e.username || e.name;

export class Activity {
  constructor(store) {
    this.store = store;
    this.saving = Promise.resolve(); // one event after the other, so none is lost
    this.lastView = new Map();
    store.beforeClose(() => this.saving);
  }

  /** Saves one event. The person does not wait for it, and a failure here never stops their work. */
  record(user, area, text, link = '') {
    const at = new Date();
    const id = dayOf(at);
    const { username = '', name = '', role = '' } = user || {};
    const event = { at: at.toISOString(), username, name, role, area, text: String(text).slice(0, 500), link };
    this.saving = this.saving
      .then(async () => {
        const day = this.store.get('activity', id) || { day: id, events: [] };
        day.events.push(event);
        await this.store.put('activity', id, day);
      })
      .catch((e) => console.error(`The activity record could not be saved: ${e.message}`));
    return this.saving;
  }

  /** Looking at the same page again within one hour is one visit. */
  recordView(user, text, link) {
    const key = `${personKey(user)} ${text}`;
    if (Date.now() - (this.lastView.get(key) || 0) < HOUR) return;
    if (this.lastView.size > 5000) this.lastView.clear();
    this.lastView.set(key, Date.now());
    this.record(user, 'view', text, link);
  }

  /** Every event of the last days, newest first. */
  events(days) {
    const from = daysAgo(days - 1);
    return this.store
      .list('activity')
      .filter((d) => d.day >= from)
      .flatMap((d) => d.events.map((e) => ({ ...e, day: d.day, areaLabel: AREAS[e.area] || e.area })))
      .sort((a, b) => (a.at < b.at ? 1 : -1));
  }

  /** One line for each person, with what they did in these days. "known" is everybody who ever signed in. */
  people(events, known) {
    const byPerson = new Map(
      known.map((p) => [
        p.username,
        { username: p.username, name: p.name, level: p.roleLabel, lastSeen: p.lastSignIn },
      ]),
    );
    for (const e of events) {
      const key = personKey(e);
      if (!key || e.area === 'refused') continue;
      const p = byPerson.get(key) || { username: e.username, name: e.name, level: ROLES[e.role] || '', lastSeen: '' };
      byPerson.set(key, p);
      if (e.at > (p.lastSeen || '')) p.lastSeen = e.at;
      p.days = (p.days || new Set()).add(e.day);
      if (e.area === 'sign-in') p.signIns = (p.signIns || 0) + 1;
      else if (e.area === 'view') p.views = (p.views || 0) + 1;
      else p.changes = (p.changes || 0) + 1;
    }
    return [...byPerson.values()]
      .map((p) => ({ signIns: 0, views: 0, changes: 0, ...p, days: p.days?.size || 0 }))
      .sort((a, b) => ((a.lastSeen || '') < (b.lastSeen || '') ? 1 : -1));
  }
}

/** A cell that starts with = + - @ could run as a formula in Excel, so it gets a quote in front. */
const csvCell = (value) =>
  `"${String(value ?? '')
    .replace(/^[=+\-@\t\r]/, "'$&")
    .replaceAll('"', '""')}"`;

export function addUsageRoutes(api, { activity, people }) {
  const daysFrom = (req) => Math.min(Math.max(Number(req.query.days) || 30, 1), 3660);

  api.get('/usage', (req, res) => {
    const events = activity.events(daysFrom(req));
    const list = activity.people(events, people.list());
    const active = (from) => new Set(events.filter((e) => e.day >= from && e.area !== 'refused').map(personKey)).size;
    res.json({
      now: people.activeNow(),
      today: active(daysAgo(0)),
      week: active(daysAgo(6)),
      total: list.length,
      people: list,
      areas: AREAS,
      eventCount: events.length,
      events: events.slice(0, 1000),
    });
  });

  api.get('/usage.csv', (req, res) => {
    const rows = activity
      .events(daysFrom(req))
      .map((e) => [e.at, e.name, e.username, ROLES[e.role] || '', e.areaLabel, e.text, e.link]);
    const lines = [['Time (UTC)', 'Name', 'SOE ID', 'Level', 'Area', 'What', 'Page'], ...rows];
    // The first character tells Excel that the file is UTF-8.
    res.type('text/csv').attachment('orion-runbook-usage.csv');
    res.send(`\uFEFF${lines.map((line) => line.map(csvCell).join(',')).join('\r\n')}\r\n`);
  });
}
