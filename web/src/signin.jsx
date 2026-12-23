import { useState } from 'react';
import { api } from './lib.jsx';

export function SignIn({ me, onSignedIn }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const withDirectory = me.mode === 'ldap';
  const checkCaps = (e) => setCapsLock(!!e.getModifierState?.('CapsLock'));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(
        'POST',
        '/auth/login',
        withDirectory ? { username: username.trim(), password } : { passcode: password },
      );
      onSignedIn();
    } catch (problem) {
      setError(problem.message);
      setPassword('');
      setBusy(false);
    }
  };

  return (
    <div className="signin">
      <main>
        <h1>Orion Runbook</h1>
        <p className="muted">Production deployment runbooks</p>
        {me.missing.length > 0 ? (
          <div className="note warn">
            <strong>Sign-in is not set up on this server yet</strong>
            <div>
              The administrator needs to set:
              <ul>
                {me.missing.map((name) => (
                  <li key={name}>
                    <code>{name}</code>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <form className="stack" onSubmit={submit}>
            {error && (
              <div className="note bad" role="alert">
                <div>{error}</div>
              </div>
            )}
            {withDirectory && (
              <label className="field">
                <span className="label">SOE ID</span>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus
                  required
                />
              </label>
            )}
            <div className="field">
              <label className="label" htmlFor="password">
                {withDirectory ? 'Password' : 'Passcode'}
              </label>
              <div className="password">
                <input
                  id="password"
                  type={shown ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={checkCaps}
                  onKeyUp={checkCaps}
                  autoComplete="current-password"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoFocus={!withDirectory}
                  required
                />
                <button type="button" className="plain" aria-pressed={shown} onClick={() => setShown(!shown)}>
                  {shown ? 'Hide' : 'Show'}
                </button>
              </div>
              {capsLock && (
                <span className="hint" role="status">
                  Caps Lock is on.
                </span>
              )}
            </div>
            <button className="primary" disabled={busy || !password || (withDirectory && !username.trim())}>
              {busy ? 'Signing in' : 'Sign in'}
            </button>
            {withDirectory && <p className="muted small">Your password is not saved.</p>}
          </form>
        )}
      </main>
    </div>
  );
}
