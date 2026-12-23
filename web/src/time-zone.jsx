// Choosing the time zone of a runbook. The last choice is kept for the next one.
const KEPT = 'runbook-time-zone';
const COMMON = [
  ['America/Chicago', 'Central time (Dallas, Chicago)'],
  ['America/New_York', 'Eastern time (New York)'],
  ['America/Denver', 'Mountain time (Denver)'],
  ['America/Phoenix', 'Arizona (Phoenix)'],
  ['America/Los_Angeles', 'Pacific time (Los Angeles)'],
];
const others = Intl.supportedValuesOf('timeZone').filter((zone) => !COMMON.some(([id]) => id === zone));

/** The last choice, or the zone of this computer. */
export const myTimeZone = () => localStorage.getItem(KEPT) || Intl.DateTimeFormat().resolvedOptions().timeZone;

export function TimeZoneSelect({ value, onChange, ...rest }) {
  const known = COMMON.some(([id]) => id === value) || others.includes(value);
  return (
    <select
      {...rest}
      value={value}
      onChange={(e) => {
        localStorage.setItem(KEPT, e.target.value);
        onChange(e.target.value);
      }}
    >
      {!known && <option value={value}>{value}</option>}
      <optgroup label="United States">
        {COMMON.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </optgroup>
      <optgroup label="All time zones">
        {others.map((id) => (
          <option key={id} value={id}>
            {id.replaceAll('_', ' ')}
          </option>
        ))}
      </optgroup>
    </select>
  );
}
