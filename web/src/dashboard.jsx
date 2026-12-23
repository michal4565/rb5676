// How the releases went over time. The numbers come from the deployments recorded in the runbooks
// and in the Deployment history, so this page fills itself.
import { useState } from 'react';
import { City, monthLabel, monthName, resultText } from './city.jsx';
import { Empty, Link, Loaded, Page, Section, Table, fmtDate, useLoad } from './lib.jsx';

const PERIODS = [
  [6, 'Last 6 months'],
  [12, 'Last 12 months'],
  [24, 'Last 2 years'],
];
const sum = (x) => x.good + x.bad;

export function Dashboard() {
  const [months, setMonths] = useState(12);
  const state = useLoad(`/dashboard?months=${months}`, 60000);
  return (
    <Page
      title="Dashboard"
      about="PROD deployments over time. It grows by itself when results are recorded in a runbook."
      actions={
        <select aria-label="Period" value={months} onChange={(e) => setMonths(Number(e.target.value))}>
          {PERIODS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      }
    >
      <Loaded state={state}>{(data) => <Charts data={data} />}</Loaded>
    </Page>
  );
}

function Charts({ data }) {
  const figures = [
    ['Releases in PROD', data.releases],
    ['Deployments in PROD', data.deployments],
    ['Went well', data.deployments ? `${Math.round((data.good / data.deployments) * 100)}%` : 'No data'],
    ['Failed or rolled back', data.bad],
    ['Open runbooks', data.open],
  ];
  return (
    <>
      <dl className="figures">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {data.deployments ? (
        <>
          <ByServiceAndMonth data={data} />
          <div className="side-by-side">
            <Section title="Releases in each month">
              <Columns data={data} />
            </Section>
            <Section title="Most deployed">
              <Bars services={data.services.slice(0, 10)} />
            </Section>
          </div>
        </>
      ) : (
        <Section>
          <Empty title="Nothing to show for this period yet">
            Record a PROD result in a runbook, or add earlier deployments under{' '}
            <Link to="/history">Deployment history</Link>. This page then fills itself.
          </Empty>
        </Section>
      )}
      {data.next.length > 0 && <Next list={data.next} />}
    </>
  );
}

const Legend = () => (
  <ul className="legend">
    <li className="good">Successful</li>
    <li className="bad">Failed or rolled back</li>
  </ul>
);

function ByServiceAndMonth({ data }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Section
      title="Every service, month by month"
      about="The higher the tower, the more PROD deployments."
      actions={
        <div className="tabs">
          <button aria-pressed={!asTable} onClick={() => setAsTable(false)}>
            3D
          </button>
          <button aria-pressed={asTable} onClick={() => setAsTable(true)}>
            Table
          </button>
        </div>
      }
      flush={asTable}
    >
      {asTable ? (
        <Table columns={['Service', ...data.months.map((m, i) => monthLabel(data.months, i)), 'Total']}>
          {data.services.map((s) => (
            <tr key={s.id}>
              <th scope="row">{s.name}</th>
              {s.months.map((m, i) => (
                <td key={data.months[i]} className="num">
                  {sum(m) || ''}
                  {m.bad > 0 && <div className="small muted">{m.bad} failed</div>}
                </td>
              ))}
              <td className="num strong">{sum(s)}</td>
            </tr>
          ))}
        </Table>
      ) : (
        <>
          <Legend />
          <City key={data.months.length} months={data.months} services={data.services} />
        </>
      )}
    </Section>
  );
}

/** One bar in two parts. size is a share of the longest bar. */
const Bar = ({ value, most, direction }) => (
  <span className="bar">
    {['good', 'bad'].map(
      (kind) =>
        value[kind] > 0 && <i key={kind} className={kind} style={{ [direction]: `${(value[kind] / most) * 100}%` }} />,
    )}
  </span>
);

function Columns({ data }) {
  const most = Math.max(...data.perMonth.map(sum), 1);
  return (
    <>
      <Legend />
      <ol className="columns">
        {data.perMonth.map((m, i) => (
          <li key={data.months[i]} title={`${monthName(data.months[i], 'long')}: ${resultText(m) || 'no release'}`}>
            <span className="num">{sum(m) || ''}</span>
            <Bar value={m} most={most} direction="height" />
            <small>{monthName(data.months[i]).split(' ')[0]}</small>
          </li>
        ))}
      </ol>
    </>
  );
}

function Bars({ services }) {
  const most = Math.max(...services.map(sum), 1);
  return (
    <>
      <Legend />
      <ol className="bars">
        {services.map((s) => (
          <li key={s.id} title={`${s.name}: ${resultText(s)}`}>
            <span>{s.name}</span>
            <Bar value={s} most={most} direction="width" />
            <span className="num">{sum(s)}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

const Next = ({ list }) => (
  <Section title="Next releases" flush>
    <Table columns={['PROD date', 'Release', 'What', 'Main deployer']}>
      {list.map((r) => (
        <tr key={r.id}>
          <td className="nowrap">{fmtDate(r.prod)}</td>
          <td>
            <Link className="strong" to={`/runbooks/${r.id}`}>
              {r.title}
            </Link>
          </td>
          <td>{r.targets.join(', ')}</td>
          <td>{r.deployer}</td>
        </tr>
      ))}
    </Table>
  </Section>
);
