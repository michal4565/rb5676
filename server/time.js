// Dates and times as text, in the time zone of the runbook.
// A moment (2026-12-29T23:10:00.000Z) is moved to that zone. A typed date or window time is shown as typed.

/** The time zone of the computer the app runs on. Used when a runbook has none of its own. */
export const HOME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Returns the zone, or '' when it is not a real one such as America/Chicago. */
export function timeZoneOrEmpty(value) {
  try {
    return value ? new Intl.DateTimeFormat('en-US', { timeZone: String(value) }).resolvedOptions().timeZone : '';
  } catch {
    return '';
  }
}

/** 2026-12-29 or 2026-12-29T18:00 as "Dec 29, 2026" or "Dec 29, 2026, 6:00 PM". */
export function dateText(value) {
  if (!value) return '';
  const hasTime = value.includes('T');
  return new Date(hasTime ? `${value.slice(0, 16)}Z` : `${value}T00:00Z`).toLocaleString('en-US', {
    timeZone: 'UTC', // the value has no zone, so it must not be moved
    dateStyle: 'medium',
    ...(hasTime ? { timeStyle: 'short' } : {}),
  });
}

/** CST or CDT, depending on the day. */
const zoneName = (date, timeZone) =>
  new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName').value;

/** "Dec 29, 2026, 5:10 PM CST" */
export function momentText(value, zone) {
  if (!value) return '';
  const timeZone = zone || HOME_ZONE;
  const date = new Date(value);
  const text = date.toLocaleString('en-US', { timeZone, dateStyle: 'medium', timeStyle: 'short' });
  return `${text} ${zoneName(date, timeZone)}`;
}

/** "Dec 29, 2026, 6:00 PM to 10:00 PM CST" */
export function windowText(start, end, zone) {
  if (!start && !end) return '';
  const sameDay = start && end && start.slice(0, 10) === end.slice(0, 10);
  const endText = sameDay ? dateText(end).split(', ').at(-1) : dateText(end);
  const text = [dateText(start), endText].filter(Boolean).join(' to ');
  return `${text} ${zoneName(new Date(`${start || end}Z`), zone || HOME_ZONE)}`;
}

/** The day on the calendar in that zone, as 2026-12-29. */
export const dayIn = (value, zone) => new Date(value).toLocaleDateString('en-CA', { timeZone: zone || HOME_ZONE });
