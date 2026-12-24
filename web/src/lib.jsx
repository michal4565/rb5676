// Things every screen uses: server calls, page addresses, and small display parts.
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Ban, Check, Circle, CircleAlert, CircleCheck, CircleDot, CircleX, Clock } from 'lucide-react';

// ---- The name typed at the top of the page. Only used when nobody signs in.
let typedName = localStorage.getItem('runbook-name') || '';
export const getTypedName = () => typedName;
export const setTypedName = (name) => {
  typedName = name.trim();
  localStorage.setItem('runbook-name', typedName);
};

// ---- Light or dark. Light is used until the person chooses.
export const getTheme = () => localStorage.getItem('runbook-theme') || 'light';
export const setTheme = (theme) => {
  localStorage.setItem('runbook-theme', theme);
  document.documentElement.dataset.theme = theme;
};

// ---- Server calls
export async function api(method, url, body) {
  const isForm = body instanceof FormData;
  const headers = { 'X-Runbook': '1', 'X-User': encodeURIComponent(typedName) };
  if (body && !isForm) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(`/api${url}`, { method, headers, body: isForm ? body : body && JSON.stringify(body) });
  } catch {
    throw new Error('The runbook server cannot be reached. Your last change was not saved.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (data.signIn) dispatchEvent(new Event('signed-out'));
  if (/your name/.test(data.error)) document.getElementById('user')?.focus();
  throw new Error(data.error || `Error ${res.status}`);
}

/** The fields of a form as an object, by their name. */
export const formValues = (form) => Object.fromEntries(new FormData(form));

/** Loads an address, and loads it again every few seconds when "every" is given. */
export function useLoad(url, every) {
  const [state, setState] = useState({ data: null, error: '' });
  const reload = useCallback(
    () =>
      api('GET', url).then(
        (data) => setState({ data, error: '' }),
        (e) => setState((old) => ({ ...old, error: e.message })),
      ),
    [url],
  );
  useEffect(() => {
    setState({ data: null, error: '' });
    reload();
    if (!every) return undefined;
    const timer = setInterval(() => {
      if (!document.hidden) reload();
    }, every);
    return () => clearInterval(timer);
  }, [reload, every]);
  return { ...state, reload, set: (data) => setState({ data, error: '' }) };
}

/** Shows a grey box while loading, the error when it failed, and the content when it is there. */
export function Loaded({ state, children }) {
  if (state.data) {
    return (
      <>
        {state.error && <Note kind="bad">{state.error}</Note>}
        {children(state.data)}
      </>
    );
  }
  if (!state.error) return <div className="loading" role="status" aria-label="Loading" />;
  return (
    <Note kind="bad">
      {state.error} <button onClick={state.reload}>Try again</button>
    </Note>
  );
}

// ---- Page addresses
const listeners = new Set();
const tellAll = () => listeners.forEach((listener) => listener());
addEventListener('popstate', tellAll);
export function go(to) {
  history.pushState(null, '', to);
  tellAll();
  scrollTo(0, 0);
}
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useUrl = () => new URL(useSyncExternalStore(subscribe, () => location.href));
export function Link({ to, children, ...rest }) {
  const open = (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; // let the browser open a new tab
    e.preventDefault();
    go(to);
  };
  return (
    <a href={to} {...rest} onClick={open}>
      {children}
    </a>
  );
}

// ---- Shared state: { status, user, canEdit, isAdmin, run, say, refresh }
export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

// ---- Dates
const DAY = { day: '2-digit', month: 'short', year: 'numeric' };
export function fmtDate(text) {
  if (!text) return '';
  const isMoment = text.length > 10 && !text.endsWith('T00:00:00.000Z');
  if (isMoment) return new Date(text).toLocaleDateString('en-US', DAY);
  const [y, m, d] = text.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', DAY);
}
const TIME = { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' };
/** timeZone: the one of the runbook. Without it, the zone of this computer. */
export const fmtTime = (text, timeZone) => (text ? new Date(text).toLocaleString('en-US', { ...TIME, timeZone }) : '');
/** The change window is typed in the zone of the runbook, so it is shown as typed, with the name of the zone. */
export function fmtWindow({ windowStart, windowEnd, timeZone }) {
  if (!windowStart) return '';
  const zone = new Date(windowStart).toLocaleString('en-US', { timeZone, timeZoneName: 'short' }).split(' ').at(-1);
  return `${[windowStart, windowEnd]
    .filter(Boolean)
    .map((x) => fmtTime(x))
    .join(' to ')} ${zone}`;
}
/** A Jira ticket as a link, when the address of Jira is set. */
export function Ticket({ id }) {
  const { status } = useApp();
  if (!id || !status.jiraAddress) return id || null;
  return (
    <a href={`${status.jiraAddress}/browse/${encodeURIComponent(id)}`} target="_blank" rel="noreferrer">
      {id}
    </a>
  );
}

// ---- Display parts
const STATUS_KIND = {
  success: 'good',
  done: 'good',
  approved: 'good',
  issues: 'warn',
  waiting: 'warn',
  skipped: 'warn',
  pending: 'wait',
  running: 'info',
  doing: 'info',
  deploying: 'info',
  failed: 'bad',
  rejected: 'bad',
  'rolled-back': 'bad',
  na: 'off',
  cancelled: 'off',
};
const ICONS = {
  good: CircleCheck,
  warn: CircleAlert,
  bad: CircleX,
  info: CircleDot,
  wait: Clock,
  off: Ban,
  none: Circle,
};

/** A state is always an icon and a word, never a colour alone. Give the id of a state, or a kind. */
export function State({ id, kind, children }) {
  const k = kind || STATUS_KIND[id] || 'none';
  const Icon = ICONS[k];
  return (
    <span className={`state ${k}`}>
      <Icon size={16} aria-hidden="true" />
      {children}
    </span>
  );
}
export function StepIcon({ status }) {
  const Icon = status === 'done' ? CircleCheck : ICONS[STATUS_KIND[status] || 'none'];
  return <Icon size={18} className={`state ${STATUS_KIND[status] || 'none'}`} aria-hidden="true" />;
}
export const Note = ({ kind = 'info', title, children, ...rest }) => (
  <div className={`note ${kind}`} {...rest}>
    {title && <strong>{title}</strong>}
    <div>{children}</div>
  </div>
);
export const Field = ({ label, hint, wide, children }) => (
  <label className={`field ${wide ? 'wide' : ''}`}>
    <span className="label">{label}</span>
    {children}
    {hint && <span className="hint">{hint}</span>}
  </label>
);
export const Page = ({ title, back, about, actions, children }) => (
  <>
    <header className="page-head">
      <div>
        {back}
        <h1>{title}</h1>
        {about && <p className="muted">{about}</p>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </header>
    <div className="stack">{children}</div>
  </>
);
/** A titled part of a page. */
export const Section = ({ title, about, actions, flush, className = 'section', children, ...rest }) => (
  <section className={className} {...rest}>
    {title && (
      <header>
        <div>
          <h2>{title}</h2>
          {about && <p className="muted small">{about}</p>}
        </div>
        {actions}
      </header>
    )}
    <div className={flush ? 'flush' : 'body'}>{children}</div>
  </section>
);
/** columns: ['Name', 'Build']. Rows are given as <tr> elements. */
export const Table = ({ columns, children, className = '' }) => (
  <div className="scroll">
    <table className={className}>
      <thead>
        <tr>
          {columns.map((c, i) => (
            <th key={c || i}>{c}</th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  </div>
);
export const Empty = ({ title, children }) => (
  <div className="empty">
    <h2>{title}</h2>
    {children}
  </div>
);

/** Shows cleaned text from a document. Command blocks get a Copy button. */
export function Html({ html }) {
  const ref = useRef();
  const [copied, setCopied] = useState(null);
  const copy = async (e) => {
    const code = e.target.closest('pre, code');
    if (!code || e.target.closest('a') || getSelection().toString()) return;
    await navigator.clipboard?.writeText(code.textContent);
    setCopied(code.textContent.slice(0, 40));
    setTimeout(() => setCopied(null), 1500);
  };
  return (
    <>
      {/* The server has already removed everything unsafe from this HTML (server/html.js). The guide is our own text. */}
      <div
        ref={ref}
        className="doc"
        title={/<code|<pre/.test(html) ? 'Click a command to copy it' : undefined}
        onClick={copy}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {copied && (
        <span className="copied" role="status">
          <Check size={14} aria-hidden="true" /> Copied
        </span>
      )}
    </>
  );
}

/** An input that saves when you leave it, and does not lose text while the page refreshes. */
export function SaveInput({ value, onSave, ...rest }) {
  const [draft, setDraft] = useState(null);
  const save = async () => {
    if (draft !== null && draft !== (value ?? '')) await onSave(draft);
    setDraft(null);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Enter') e.currentTarget.blur();
    if (e.key === 'Escape') setDraft(null);
  };
  return (
    <input
      {...rest}
      value={draft ?? value ?? ''}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={onKeyDown}
      onBlur={save}
    />
  );
}

/** Rounded down, so 100 is only shown when everything is finished. */
export const percent = (done, total) => (total ? Math.floor((done / total) * 100) : 0);
export const Progress = ({ done, total }) => (
  <span className="num nowrap">
    <progress value={done} max={total || 1} aria-hidden="true" /> {percent(done, total)}%
  </span>
);
