import { useState } from 'react';
import { api, identity } from '../api.js';

export default function Login({ onDone, onLocal }) {
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const u = mode === 'login' ? await api.login(username, password) : await api.signup(username, password, name);
      identity.set(u);
      localStorage.setItem('mg_name', u.name);
      onDone(u);
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  return (
    <form className="lobby" onSubmit={submit}>
      <div className="logo"><span className="logo-ball">8</span> Cue Club</div>
      <p className="sub">Pool & snooker with your friends</p>

      <div className="tabs">
        <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>Log in</button>
        <button type="button" className={mode === 'signup' ? 'on' : ''} onClick={() => setMode('signup')}>Sign up</button>
      </div>

      <input className="input" placeholder="Username" autoComplete="username" autoCapitalize="none" value={username}
        maxLength={16} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} />
      {mode === 'signup' && <input className="input" placeholder="Display name (optional)" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />}
      <input className="input" type="password" placeholder="Password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
        value={password} onChange={(e) => setPassword(e.target.value)} />

      <button className="btn primary" disabled={busy || username.length < 3 || password.length < 6}>
        {busy ? '…' : mode === 'login' ? 'Log in' : 'Create account'}
      </button>
      {err && <div className="err">{err}</div>}

      <div className="divider">no account needed for</div>
      <button type="button" className="btn" onClick={onLocal}>📱 Pass & play (same device)</button>
    </form>
  );
}
