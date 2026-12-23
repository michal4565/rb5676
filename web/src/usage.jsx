// Who uses the app, when, and what they did. Only administrators see this page.
import { useState } from 'react';
import { Empty, Link, Loaded, Page, Section, State, Table, fmtDate, fmtTime, useLoad } from './lib.jsx';

const PERIODS = [
  [7, 'Last 7 days'],
  [30, 'Last 30 days'],
  [90, 'Last 90 days'],
  [365, 'Last year'],
  [3660, 'Everything'],
];
const personOf = (e) => e.username || e.name;
const clock = (text) => new Date(text).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

export function Usage() {
  const [days, setDays] = useState(30);
  const state = useLoad(`/usage?days=${days}`, 30000);
  return (
    <Page
      title="Usage"
      about="Who uses the app, when, and what they changed."
      actions={
        <>
          <select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {PERIODS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <a className="btn" href={`/api/usage.csv?days=${days}`}>
            Download for Excel
          </a>
        </>
      }
    >
      <Loaded state={state}>{(usage) => <Details usage={usage} />}</Loaded>
    </Page>
  );
}

function Details({ usage }) {
  const [person, setPerson] = useState('');
  const figures = [
    ['Using it now', usage.now],
    ['Today', usage.today],
    ['Last 7 days', usage.week],
    ['People in total', usage.total],
  ];
  return (
    <>
      <dl className="figures">
        {figures.map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="num">{count}</dd>
          </div>
        ))}
      </dl>
      <Section title="People" about="Choose a name to see only what that person did." flush>
        <Table columns={['Name', 'SOE ID', 'Level', 'Last seen', 'Days used', 'Sign-ins', 'Pages opened', 'Changes']}>
          {usage.people.map((p) => (
            <tr key={personOf(p)}>
              <td>
                <button className="link" onClick={() => setPerson(personOf(p))}>
                  {p.name}
                </button>
              </td>
              <td className="mono">{p.username}</td>
              <td>{p.level}</td>
              <td className="nowrap">{fmtTime(p.lastSeen)}</td>
              <td className="num">{p.days}</td>
              <td className="num">{p.signIns}</td>
              <td className="num">{p.views}</td>
              <td className="num">{p.changes}</td>
            </tr>
          ))}
        </Table>
      </Section>
      <ActivityList usage={usage} person={person} setPerson={setPerson} />
    </>
  );
}

function ActivityList({ usage, person, setPerson }) {
  const [area, setArea] = useState('');
  const [find, setFind] = useState('');
  const text = find.toLowerCase();
  const events = usage.events.filter(
    (e) =>
      (!person || personOf(e) === person) &&
      (!area || e.area === area) &&
      `${e.name} ${e.username} ${e.text}`.toLowerCase().includes(text),
  );
  const days = [...new Set(events.map((e) => e.day))];
  return (
    <Section title="What was done" flush>
      <div className="toolbar">
        <div className="row">
          <select aria-label="Person" value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">Everybody</option>
            {usage.people.map((p) => (
              <option key={personOf(p)} value={personOf(p)}>
                {p.name}
              </option>
            ))}
          </select>
          <select aria-label="Kind" value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="">All kinds</option>
            {Object.entries(usage.areas).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <input
          type="search"
          aria-label="Find in the record"
          placeholder="Find in the record"
          value={find}
          onChange={(e) => setFind(e.target.value)}
        />
      </div>
      {!events.length && <Empty title="Nothing found" />}
      {days.map((day) => {
        const ofDay = events.filter((e) => e.day === day);
        const people = new Set(ofDay.filter((e) => e.area !== 'refused').map(personOf)).size;
        return (
          <section key={day} className="day">
            <h3>
              {fmtDate(day)}
              <span className="muted">
                {people} {people === 1 ? 'person' : 'people'}, {ofDay.length} {ofDay.length === 1 ? 'entry' : 'entries'}
              </span>
            </h3>
            <ul>
              {ofDay.map((e, i) => (
                <li key={e.at + i}>
                  <span className="num muted">{clock(e.at)}</span>
                  <b>{e.name || e.username}</b>
                  {e.area === 'refused' ? (
                    <State kind="bad">{e.areaLabel}</State>
                  ) : (
                    <span className="muted">{e.areaLabel}</span>
                  )}
                  <span>{e.link ? <Link to={e.link}>{e.text}</Link> : e.text}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {usage.eventCount > usage.events.length && (
        <p className="muted small more">
          The newest {usage.events.length} of {usage.eventCount} entries are shown. The Excel file has all of them.
        </p>
      )}
    </Section>
  );
}
