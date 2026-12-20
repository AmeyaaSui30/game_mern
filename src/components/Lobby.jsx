import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { setupGame } from '../game/rules.js';
import { sfx } from '../game/sound.js';

const GAME_NAME = { pool: '8 Ball', snooker: 'Snooker' };
const ICON = { pool: '🎱', snooker: '🔴' };

function ago(t) {
  const s = (Date.now() - new Date(t)) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  return Math.floor(s / 86400) + 'd';
}
const Avatar = ({ name, online }) => (
  <div className="avatar">{(name || '?')[0].toUpperCase()}{online != null && <i className={`dot ${online ? 'on' : ''}`} />}</div>
);

export default function Lobby({ onStart, onLogout }) {
  const [name, setName] = useState(localStorage.getItem('mg_name') || '');
  const [type, setType] = useState(localStorage.getItem('mg_type') || 'pool');
  const [friendCode, setFriendCode] = useState('');
  const [home, setHome] = useState(null);      // { me, friends, invites, games }
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const seenInvites = useRef(new Set()), loaded = useRef(false);

  const nm = () => { const n = name.trim() || 'Player'; localStorage.setItem('mg_name', n); return n; };
  useEffect(() => localStorage.setItem('mg_type', type), [type]);

  // ---- load + poll the home feed
  async function refresh() {
    try {
      const h = await api.me();
      let fresh = false;
      for (const i of h.invites) if (!seenInvites.current.has(i.id)) { seenInvites.current.add(i.id); fresh = true; }
      if (fresh && loaded.current) sfx('turn');
      loaded.current = true;
      setHome(h); setOffline(false);
      const turns = h.games.filter((g) => g.myTurn).length + h.invites.length;
      document.title = (turns ? `(${turns}) ` : '') + 'Cue Club';
    } catch (e) {
      if (e.status === 401) return onLogout();
      setOffline(true);
    }
  }
  useEffect(() => {
    let t, stop = false;
    const loop = async () => { await refresh(); if (!stop) t = setTimeout(loop, document.hidden ? 10000 : 3000); };
    loop();
    return () => { stop = true; clearTimeout(t); document.title = 'Cue Club'; };
  }, []);

  // keep server-side name in sync
  useEffect(() => {
    if (!home || !name.trim() || name.trim() === home.me.name) return;
    const t = setTimeout(() => api.rename(nm()).catch(() => {}), 600);
    return () => clearTimeout(t);
  }, [name, home?.me.name]);

  const run = async (fn) => { setBusy(true); setMsg(''); try { await fn(); } catch (e) { setMsg(e.message); } finally { setBusy(false); } };
  const go = (game, token, me, extra = {}) => {
    onStart({ mode: 'online', type: game.type, code: game.code, token, me, initial: game, ...extra });
  };

  const invite = (f) => run(async () => { const r = await api.invite(f.uid, type, setupGame(type)); go(r.game, r.token, r.me, { inviting: f.name }); });
  const respond = (i, action) => run(async () => {
    const r = await api.respond(i.id, action);
    if (action === 'accept') go(r.game, r.token, r.me); else refresh();
  });
  const open = (g) => run(async () => { const game = await api.get(g.code); go(game, g.token, g.me); });
  const addFriend = () => run(async () => { const r = await api.addFriend(friendCode); setFriendCode(''); setMsg(`${r.name} added!`); refresh(); });
  const removeFriend = (f) => confirm(`Remove ${f.name} from friends?`) && run(async () => { await api.removeFriend(f.uid); refresh(); });
  const yourTurn = home?.games.filter((g) => g.myTurn) || [];
  const others = home?.games.filter((g) => !g.myTurn) || [];

  return (
    <div className="lobby">
      <div className="logo"><span className="logo-ball">8</span> Cue Club</div>

      <div className="me-card">
        <Avatar name={name || 'P'} />
        <input className="input bare" placeholder="Your name" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
        {home && <span className="muted small">@{home.me.username}</span>}
        <button className="pill ghost" onClick={onLogout} title="Log out">⎋</button>
      </div>

      <div className="cards">
        {['pool', 'snooker'].map((t) => (
          <button key={t} className={`card ${type === t ? 'active' : ''}`} onClick={() => setType(t)}>
            <span className="card-ico">{ICON[t]}</span>{t === 'pool' ? '8 Ball Pool' : 'Snooker'}
          </button>
        ))}
      </div>

      {msg && <div className="note" onClick={() => setMsg('')}>{msg}</div>}
      {offline && <div className="err">Can't reach the server — online play unavailable. Pass & play still works.</div>}

      {home?.invites.length > 0 && (
        <section>
          <h3>Invites</h3>
          {home.invites.map((i) => (
            <div key={i.id} className="item invite">
              <Avatar name={i.fromName} />
              <div className="item-main"><b>{i.fromName}</b><span>wants to play {ICON[i.type]} {GAME_NAME[i.type]}</span></div>
              <button className="pill primary" disabled={busy} onClick={() => respond(i, 'accept')}>Play</button>
              <button className="pill ghost" disabled={busy} onClick={() => respond(i, 'decline')}>✕</button>
            </div>
          ))}
        </section>
      )}

      {home?.games.length > 0 && (
        <section>
          <h3>Games</h3>
          {[...yourTurn, ...others].map((g) => (
            <button key={g.code} className="item" disabled={busy} onClick={() => open(g)}>
              <Avatar name={g.opponent || '?'} />
              <div className="item-main">
                <b>{g.opponent || 'Waiting for opponent…'}</b>
                <span>{ICON[g.type]} {GAME_NAME[g.type]} · {ago(g.at)}</span>
              </div>
              {g.myTurn ? <span className="badge hot">Your turn</span>
                : g.result ? <span className={`badge ${g.result}`}>{g.result === 'won' ? 'Won' : g.result === 'lost' ? 'Lost' : 'Tie'}</span>
                : g.status === 'waiting' ? <span className="badge">Pending</span>
                : g.status === 'over' ? <span className="badge">Ended</span>
                : <span className="badge">Their turn</span>}
            </button>
          ))}
        </section>
      )}

      {home && (
        <section>
          <h3>Friends</h3>
          {home.friends.length === 0 && <p className="muted small">No friends yet. Tell them your username <b>@{home.me.username}</b> or add theirs below.</p>}
          {home.friends.map((f) => (
            <div key={f.uid} className="item">
              <Avatar name={f.name} online={f.online} />
              <div className="item-main"><b>{f.name}</b><span>@{f.username} · {f.online ? 'Online' : 'Offline'}</span></div>
              <button className="pill primary" disabled={busy} onClick={() => invite(f)}>Invite {ICON[type]}</button>
              <button className="pill ghost" onClick={() => removeFriend(f)} title="Remove friend">⋯</button>
            </div>
          ))}
          <div className="row">
            <input className="input" placeholder="Add friend by @username" autoCapitalize="none" value={friendCode} maxLength={17}
              onChange={(e) => setFriendCode(e.target.value.toLowerCase().replace(/[^a-z0-9_@]/g, ''))} onKeyDown={(e) => e.key === 'Enter' && addFriend()} />
            <button className="btn primary" disabled={busy || friendCode.replace('@', '').length < 3} onClick={addFriend}>Add</button>
          </div>
        </section>
      )}

      <section>
        <h3>Same device</h3>
        <button className="btn" disabled={busy} onClick={() => onStart({ mode: 'local', type })}>📱 Pass & play</button>
      </section>
    </div>
  );
}
