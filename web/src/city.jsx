// A 3D chart: one row for each service, one column for each month, and a tower for the deployments.
// It is drawn as SVG with a little geometry, so it needs no graphics card and no extra library.
import { useRef, useState } from 'react';

const WIDTH = 1100;
const SIDE = 190; // room for the names on the left and right
const TOWER = 0.31; // half the width of a tower; the distance between two towers is 1
// Seen more from the front and above when there are many months, so the names keep apart.
const startFor = (months) => (months.length > 12 ? { turn: 20, tilt: 40 } : { turn: 35, tilt: 32 });
const limit = (value, low, high) => Math.min(Math.max(value, low), high);
const radians = (degrees) => (degrees * Math.PI) / 180;

export const monthName = (month, style = 'short') =>
  new Date(`${month}-01T00:00Z`).toLocaleDateString('en-US', { month: style, year: 'numeric', timeZone: 'UTC' });
/** 'Feb', with the year for the first one written and for the first one of a new year. */
export const monthLabel = (months, i, gap = 1) =>
  months[i - gap]?.slice(0, 4) === months[i].slice(0, 4) ? monthName(months[i]).split(' ')[0] : monthName(months[i]);
export const resultText = ({ good, bad }) =>
  [good && `${good} successful`, bad && `${bad} failed or rolled back`].filter(Boolean).join(', ');

export function City({ months, services }) {
  const [view, setView] = useState(() => startFor(months));
  const [turned, setTurned] = useState(false);
  const [tip, setTip] = useState(null);
  const drag = useRef(null);
  const box = useRef();

  // ---- From a place in the scene to a place on the screen
  const sin = Math.sin(radians(view.turn));
  const cos = Math.cos(radians(view.turn));
  const halfX = months.length / 2;
  const halfZ = services.length / 2;
  const across = 2 * (halfX * cos + halfZ * Math.abs(sin));
  const deep = 2 * (halfX * Math.abs(sin) + halfZ * cos);
  const unit = Math.min((WIDTH - 2 * SIDE) / across, 56);
  const flat = Math.sin(radians(view.tilt));
  const up = Math.cos(radians(view.tilt));
  const most = Math.max(...services.flatMap((s) => s.months.map((m) => m.good + m.bad)), 1);
  const step = Math.min(64, 190 / most); // the height of one deployment
  const top = most * step * up + 24;
  const height = top + deep * unit * flat + 50;
  const depth = (x, z) => x * sin + z * cos;
  const place = (x, y, z) => [
    WIDTH / 2 + (x * cos - z * sin) * unit,
    top + (depth(x, z) + deep / 2) * unit * flat - y * up,
  ];
  const shape = (...points) =>
    points
      .map((p) =>
        place(...p)
          .map((n) => n.toFixed(1))
          .join(','),
      )
      .join(' ');

  /** The three sides of a block that can be seen. */
  const block = (x, z, from, to, kind, hasRoof) => {
    const right = sin >= 0 ? x + TOWER : x - TOWER;
    const front = z + TOWER;
    const [x1, x2, z1] = [x - TOWER, x + TOWER, z - TOWER];
    return (
      <g key={kind} className={kind}>
        <polygon
          className="front"
          points={shape([x1, from, front], [x2, from, front], [x2, to, front], [x1, to, front])}
        />
        <polygon
          className="end"
          points={shape([right, from, z1], [right, from, front], [right, to, front], [right, to, z1])}
        />
        {hasRoof && (
          <polygon className="roof" points={shape([x1, to, z1], [x2, to, z1], [x2, to, front], [x1, to, front])} />
        )}
      </g>
    );
  };

  // The service with the most deployments stands at the back, so it hides nobody.
  const towers = services
    .flatMap((service, row) =>
      service.months.map((m, column) => ({
        ...m,
        service,
        month: months[column],
        x: column - halfX + 0.5,
        z: row - halfZ + 0.5,
      })),
    )
    .filter((t) => t.good + t.bad > 0)
    .sort((a, b) => depth(a.x, a.z) - depth(b.x, b.z));

  // ---- Turning it with the mouse or the arrow keys
  const turnBy = (turn, tilt) => {
    setTurned(true);
    setView((v) => ({ turn: limit(v.turn + turn, -70, 70), tilt: limit(v.tilt + tilt, 12, 70) }));
  };
  const onKeyDown = (e) => {
    const move = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 4], ArrowDown: [0, -4] }[e.key];
    if (!move) return;
    e.preventDefault();
    turnBy(...move);
  };
  const onPointerMove = (e) => {
    if (!drag.current) return;
    turnBy((drag.current.x - e.clientX) * 0.3, (e.clientY - drag.current.y) * 0.2);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const showTip = (t) => (e) => {
    if (drag.current) return;
    const area = box.current.getBoundingClientRect();
    setTip({ ...t, left: limit(e.clientX - area.left, 120, area.width - 120), top: e.clientY - area.top });
  };

  const side = sin >= 0 ? 1 : -1; // the side of the floor where the names of the services are
  // When two names would touch, only every second or third one is written.
  const [stepX, stepY] = [cos * unit, Math.abs(sin) * unit * flat];
  const monthGap = Math.ceil(Math.min(56 / stepX, 13 / Math.max(stepY, 0.1)));
  const serviceGap = Math.ceil(13 / (cos * unit * flat));
  return (
    <div className="city" ref={box}>
      <svg
        viewBox={`0 0 ${WIDTH} ${height.toFixed(0)}`}
        role="img"
        aria-label="PROD deployments by service and month. Choose Table to read the numbers."
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY };
          setTip(null);
        }}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <polygon
          className="floor"
          points={shape([-halfX, 0, -halfZ], [halfX, 0, -halfZ], [halfX, 0, halfZ], [-halfX, 0, halfZ])}
        />
        {months.map((m, i) => (
          <polyline key={m} className="gridline" points={shape([i - halfX, 0, -halfZ], [i - halfX, 0, halfZ])} />
        ))}
        {services.map((s, i) => (
          <polyline key={s.id} className="gridline" points={shape([-halfX, 0, i - halfZ], [halfX, 0, i - halfZ])} />
        ))}
        {months.map((m, i) => {
          if (i % monthGap) return null;
          const [x, y] = place(i - halfX + 0.5, 0, halfZ + 0.3);
          return (
            <text key={m} x={x} y={y + 12} textAnchor={side > 0 ? 'end' : 'start'}>
              {monthLabel(months, i, monthGap)}
            </text>
          );
        })}
        {services.map((s, i) => {
          if (i % serviceGap) return null;
          const [x, y] = place(side * (halfX + 0.3), 0, i - halfZ + 0.5);
          return (
            <text key={s.id} x={x} y={y + 6} textAnchor={side > 0 ? 'start' : 'end'}>
              {s.name}
            </text>
          );
        })}
        {towers.map((t) => (
          <g
            key={t.service.id + t.month}
            className="tower"
            onPointerEnter={showTip(t)}
            onPointerMove={showTip(t)}
            onPointerLeave={() => setTip(null)}
          >
            {t.good > 0 && block(t.x, t.z, 0, t.good * step, 'good', !t.bad)}
            {t.bad > 0 && block(t.x, t.z, t.good * step, (t.good + t.bad) * step, 'bad', true)}
          </g>
        ))}
      </svg>
      {tip && (
        <div className="tip" style={{ left: tip.left, top: tip.top }}>
          <b>{resultText(tip)}</b>
          <span>{tip.service.name}</span>
          <span>{monthName(tip.month, 'long')}</span>
        </div>
      )}
      <div className="row city-foot">
        <span className="muted small">Drag to turn it, or use the arrow keys.</span>
        {turned && (
          <button className="plain small" onClick={() => (setView(startFor(months)), setTurned(false))}>
            Turn back
          </button>
        )}
      </div>
    </div>
  );
}
