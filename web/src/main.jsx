// The frame around every screen: sign-in, menu, messages, and which screen belongs to which address.
import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Moon, Sun, X } from 'lucide-react';
import '@fontsource-variable/red-hat-text';
import '@fontsource-variable/red-hat-mono';
import './style.css';
import { AppContext, Link, Page, State, api, getTheme, getTypedName, setTheme, setTypedName, useUrl } from './lib.jsx';
import { SignIn } from './signin.jsx';
import { Releases } from './releases.jsx';
import { EditRelease, NewRelease } from './release-form.jsx';
import { Runbook } from './runbook.jsx';
import { DocumentPage, Documents } from './documents.jsx';
import { Dashboard } from './dashboard.jsx';
import { History } from './history.jsx';
import { Settings } from './settings.jsx';
import { Guide } from './guide.jsx';
import { Usage } from './usage.jsx';

const SCREENS = [
  [/^\/$/, () => <Releases />],
  [/^\/new$/, () => <NewRelease />],
  [/^\/runbooks\/([\w-]+)$/, (id) => <Runbook key={id} id={id} />],
  [/^\/runbooks\/([\w-]+)\/edit$/, (id) => <EditRelease key={id} id={id} />],
  [/^\/documents$/, () => <Documents />],
  [/^\/documents\/([\w-]+)$/, (id) => <DocumentPage key={id} id={id} />],
  [/^\/dashboard$/, () => <Dashboard />],
  [/^\/history$/, () => <History />],
  [/^\/settings$/, () => <Settings />],
  [/^\/guide$/, () => <Guide />],
  [/^\/usage$/, () => <Usage />],
];
function Screen({ path }) {
  for (const [address, show] of SCREENS) {
    const match = path.match(address);
    if (match) return show(match[1]);
  }
  return (
    <Page title="Page not found">
      <Link to="/">Go to releases</Link>
    </Page>
  );
}

const MENU = [
  ['/', 'Releases', /^\/($|new|runbooks)/],
  ['/dashboard', 'Dashboard', /^\/dashboard/],
  ['/documents', 'Procedures', /^\/documents/],
  ['/history', 'Deployment history', /^\/history/],
  ['/settings', 'Settings', /^\/settings/],
  ['/guide', 'How to update', /^\/guide/],
];

const ADMIN_MENU = [['/usage', 'Usage', /^\/usage/]];

function ThemeButton() {
  const [theme, set] = useState(getTheme());
  const other = theme === 'dark' ? 'light' : 'dark';
  const Icon = other === 'dark' ? Moon : Sun;
  const change = () => {
    setTheme(other);
    set(other);
  };
  return (
    <button className="icon" aria-label={`Use the ${other} look`} title={`Use the ${other} look`} onClick={change}>
      <Icon size={18} />
    </button>
  );
}

function StorageState({ storage }) {
  if (storage.mode === 'postgres-offline')
    return <State kind="warn">Database offline, {storage.waiting} waiting</State>;
  return <span>{storage.mode === 'postgres' ? 'Saved in Postgres' : 'Saved in local files'}</span>;
}

function Person({ me }) {
  const [name, setName] = useState(getTypedName());
  if (me.mode === 'ldap') {
    const signOut = async () => {
      await api('POST', '/auth/logout');
      location.assign('/');
    };
    return (
      <div className="person">
        <span>
          {me.user.name}
          <small>{me.user.roleLabel}</small>
        </span>
        <button className="plain" onClick={signOut}>
          Sign out
        </button>
      </div>
    );
  }
  return (
    <input
      id="user"
      className="name"
      aria-label="Your name"
      placeholder="Your name"
      value={name}
      onChange={(e) => {
        setName(e.target.value);
        setTypedName(e.target.value);
      }}
    />
  );
}

function App() {
  const { pathname } = useUrl();
  const [me, setMe] = useState(null);
  const [status, setStatus] = useState(null);
  const [message, setMessage] = useState(null);

  const loadMe = useCallback(() => api('GET', '/auth/me').then(setMe, () => setMe({ down: true })), []);
  const refresh = useCallback(() => api('GET', '/status').then(setStatus, () => {}), []);
  useEffect(() => {
    loadMe();
    addEventListener('signed-out', loadMe);
    return () => removeEventListener('signed-out', loadMe);
  }, [loadMe]);
  useEffect(() => {
    if (!me?.signedIn) return undefined;
    refresh();
    const timer = setInterval(refresh, 20000);
    return () => clearInterval(timer);
  }, [me, refresh]);
  useEffect(() => {
    if (!message || message.kind === 'bad') return undefined; // an error stays until it is closed
    const timer = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  const say = useCallback((text, kind = 'good') => setMessage(text ? { text, kind } : null), []);
  /** Runs an action, then shows "done" or the error. Returns undefined when it failed. */
  const run = useCallback(async (action, done) => {
    try {
      const result = await action();
      setMessage(done ? { text: done, kind: 'good' } : null);
      return result ?? true;
    } catch (e) {
      setMessage({ text: e.message, kind: 'bad' });
      return undefined;
    }
  }, []);

  if (me?.down)
    return (
      <main className="page">
        <div className="note bad">
          <div>The runbook server is not running. Start it, then reload this page.</div>
        </div>
      </main>
    );
  if (me && !me.signedIn) return <SignIn me={me} onSignedIn={loadMe} />;
  if (!me || !status)
    return (
      <main className="page">
        <div className="loading" role="status" aria-label="Loading" />
      </main>
    );

  const { role } = me.user;
  const shared = {
    status,
    user: me.user,
    mode: me.mode,
    canEdit: role !== 'reader',
    isAdmin: role === 'admin',
    message,
    run,
    say,
    refresh,
  };
  return (
    <AppContext.Provider value={shared}>
      <header className="masthead">
        <Link to="/" className="brand">
          Orion <b>Runbook</b>
        </Link>
        <nav aria-label="Main">
          {[...MENU, ...(shared.isAdmin ? ADMIN_MENU : [])].map(([to, label, isHere]) => (
            <Link key={to} to={to} aria-current={isHere.test(pathname) ? 'page' : undefined}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="right">
          <StorageState storage={status.storage} />
          <ThemeButton />
          <Person me={me} />
        </div>
      </header>
      <main className="page">
        <Screen path={pathname} />
      </main>
      {message && (
        <div className={`toast note ${message.kind}`} role={message.kind === 'bad' ? 'alert' : 'status'}>
          <div>{message.text}</div>
          <button className="icon" aria-label="Close message" onClick={() => setMessage(null)}>
            <X size={16} />
          </button>
        </div>
      )}
    </AppContext.Provider>
  );
}
setTheme(getTheme());
createRoot(document.getElementById('root')).render(<App />);
