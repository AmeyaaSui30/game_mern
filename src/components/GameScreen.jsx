import { useEffect, useRef, useState } from 'react';
import GameCanvas from './GameCanvas.jsx';
import { PowerBar, SpinPad } from './Controls.jsx';
import { api } from '../api.js';
import { applyRules, setupGame, poolGroupIds, SNOOKER_NAMES } from '../game/rules.js';
import { sfx, sound, setMuted } from '../game/sound.js';

export default function GameScreen({ session, onExit }) {
  const online = session.mode === 'online';
  const [game, setGame] = useState(() =>
    online ? session.initial : { state: setupGame(session.type), players: [localStorage.getItem('mg_p0') || 'Player 1', localStorage.getItem('mg_p1') || 'Player 2'], status: 'playing', version: 0 }
  );
  const [busy, setBusy] = useState(false);
  const [spin, setSpin] = useState(0);
  const [tilt, setTilt] = useState(false);
  const [err, setErr] = useState('');
  const [replaying, setReplaying] = useState(false);
  const [locked, setLocked] = useState(false);
  const [muted, setMute] = useState(sound.muted);
  const canvas = useRef(), aimRef = useRef(-Math.PI / 2), powerRef = useRef(0), lockRef = useRef(false);
  const isMouse = useRef(matchMedia('(pointer: fine)').matches).current;
  const gameRef = useRef(game), busyRef = useRef(false);
  gameRef.current = game;

  const st = game.state;
  const myTurn = game.status === 'playing' && st.winner == null && (!online || st.turn === session.me);
  const canAct = myTurn && !busy;

  // ---- online polling (Vercel-friendly: no websockets needed for turn-based play)
  useEffect(() => {
    if (!online) return;
    let stop = false, t;
    const tick = async () => {
      try {
        const g = await api.get(session.code, gameRef.current.version);
        if (!stop && !busyRef.current && !g.unchanged) {
          const cur = gameRef.current;
          if (g.version > cur.version) {
            const ls = g.lastShot;
            if (ls && ls.version === g.version && ls.by !== session.me && g.version === cur.version + 1) {
              busyRef.current = true; setBusy(true); setReplaying(true);
              sfx('cue', ls.shot.power);
              await canvas.current.play(ls.startState, ls.shot, { fast: document.hidden });
              busyRef.current = false; setBusy(false); setReplaying(false);
            }
            setGame(g);
          }
        }
      } catch {}
      if (!stop) t = setTimeout(tick, document.hidden ? 4000 : 1000);
    };
    tick();
    return () => { stop = true; clearTimeout(t); };
  }, []);

  // ---- keyboard fine aim
  useEffect(() => {
    // ←/→ fine aim (Shift = extra fine), ↑/↓ coarse, L = lock aim, hold Space to charge → release to shoot
    let charging = null;
    const k = (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'ArrowLeft') aimRef.current -= e.shiftKey ? 0.002 : 0.01;
      else if (e.key === 'ArrowRight') aimRef.current += e.shiftKey ? 0.002 : 0.01;
      else if (e.key === 'ArrowUp') aimRef.current -= 0.08;
      else if (e.key === 'ArrowDown') aimRef.current += 0.08;
      else if (e.key === 'l' || e.key === 'L') toggleLock();
      else if (e.code === 'Space') {
        e.preventDefault();
        if (charging || e.repeat || !canActRef.current) return;
        const t0 = performance.now();
        charging = setInterval(() => { powerRef.current = Math.min(1, (performance.now() - t0) / 1400); }, 16);
      } else return;
      if (e.key.startsWith('Arrow')) e.preventDefault();
    };
    const ku = (e) => {
      if (e.code !== 'Space' || !charging) return;
      clearInterval(charging); charging = null;
      const v = powerRef.current; powerRef.current = 0;
      if (v > 0.02) shootRef.current(v);
    };
    window.addEventListener('keydown', k); window.addEventListener('keyup', ku);
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('keyup', ku); clearInterval(charging); };
  }, []);

  // ---- phone tilt fine aim (gyro)
  useEffect(() => {
    if (!tilt) return;
    let last = null;
    const h = (e) => {
      if (e.gamma == null) return;
      if (last != null) aimRef.current += ((e.gamma - last) * Math.PI) / 180 * 0.35;
      last = e.gamma;
    };
    window.addEventListener('deviceorientation', h);
    return () => window.removeEventListener('deviceorientation', h);
  }, [tilt]);

  async function toggleTilt() {
    if (tilt) return setTilt(false);
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') return setErr('Motion permission denied');
      }
      setTilt(true);
    } catch { setErr('Tilt aiming not supported here'); }
  }

  function toggleLock() { lockRef.current = !lockRef.current; setLocked(lockRef.current); }
  // the canvas toggles lockRef itself on click; mirror it into React state for the button
  useEffect(() => { const i = setInterval(() => setLocked(lockRef.current), 200); return () => clearInterval(i); }, []);

  // new turn (either player) → unlock the aim
  useEffect(() => { lockRef.current = false; setLocked(false); }, [st.turn, game.version]);

  // chime when it becomes my turn (online)
  const prevTurn = useRef(myTurn);
  useEffect(() => { if (online && myTurn && !prevTurn.current) { sfx('turn'); navigator.vibrate?.([30, 40, 30]); } prevTurn.current = myTurn; }, [myTurn]);

  function placeCue(x, y) {
    setGame((g) => ({ ...g, state: { ...g.state, balls: g.state.balls.map((b) => (b.id === 0 ? { ...b, x, y } : b)) } }));
  }

  async function shoot(power) {
    if (!canAct || busyRef.current) return;
    busyRef.current = true; setBusy(true); setErr('');
    navigator.vibrate?.(20); sfx('cue', power); powerRef.current = 0;
    lockRef.current = false; setLocked(false); // next shot starts with free aim
    const startState = gameRef.current.state;
    const a = aimRef.current;
    const shot = { dx: Math.cos(a), dy: Math.sin(a), power, spin };
    const sim = await canvas.current.play(startState, shot);
    const next = applyRules(startState, sim);
    if (!online) {
      setGame((g) => ({ ...g, state: next, version: g.version + 1 }));
    } else {
      try {
        const g = await api.shot(session.code, { token: session.token, version: gameRef.current.version, shot, startState, state: next });
        setGame(g);
      } catch (e) {
        setErr(e.message);
        try { setGame(await api.get(session.code)); } catch {}
      }
    }
    setSpin(0);
    busyRef.current = false; setBusy(false);
  }
  const shootRef = useRef(shoot); shootRef.current = shoot;
  const canActRef = useRef(canAct); canActRef.current = canAct;

  async function rematch() {
    const fresh = setupGame(st.type);
    if (!online) return setGame({ ...game, state: fresh, status: 'playing', version: game.version + 1 });
    try { setGame(await api.rematch(session.code, { token: session.token, state: fresh })); } catch (e) { setErr(e.message); }
  }

  const link = online ? `${location.origin}${location.pathname}?code=${session.code}` : '';
  const share = async () => {
    try { if (navigator.share) await navigator.share({ title: 'Cue Club', text: `Play ${st.type} with me! Code ${session.code}`, url: link }); else { await navigator.clipboard.writeText(link); setErr('Link copied!'); } } catch {}
  };

  const names = game.players;
  const label = (i) => (online && i === session.me ? 'You' : names[i] || 'Waiting…');

  return (
    <div className="game">
      <header className="hud">
        {[0, 1].map((i) => (
          <div key={i} className={`player ${st.turn === i && st.winner == null ? 'on' : ''} ${i === 1 ? 'right' : ''}`}>
            <div className="avatar">{(names[i] || '?')[0]?.toUpperCase()}</div>
            <div className="pinfo">
              {online ? <div className="pname">{label(i)}</div> : (
                <input className="pname name-edit" value={names[i]} maxLength={16} placeholder={`Player ${i + 1}`} title="Tap to rename"
                  onChange={(e) => { const v = e.target.value; localStorage.setItem('mg_p' + i, v); setGame((g) => ({ ...g, players: g.players.map((n, j) => (j === i ? v : n)) })); }}
                  onBlur={(e) => { if (!e.target.value.trim()) { const v = `Player ${i + 1}`; localStorage.setItem('mg_p' + i, v); setGame((g) => ({ ...g, players: g.players.map((n, j) => (j === i ? v : n)) })); } }}
                  onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} />
              )}
              {st.type === 'pool' ? <PoolGroup st={st} i={i} /> : <div className="score">{st.snooker.scores[i]}</div>}
            </div>
          </div>
        ))}
      </header>

      <div className="status">
        <span>{st.winner != null ? '' : myTurn ? (online ? 'Your turn' : `${names[st.turn]}'s turn`) : `${label(st.turn)}'s turn`}</span>
        {st.type === 'snooker' && st.winner == null && <span className="on-ball">On: {onBallLabel(st)}</span>}
        {st.message && <span className="msg">{st.message}</span>}
        {st.ballInHand && canAct && <span className="msg">Drag the cue ball to place it</span>}
        {replaying && <span className="msg">Tap table to skip ⏩</span>}
      </div>

      <main className="table-area">
        <PowerBar disabled={!canAct} powerRef={powerRef} onShoot={shoot} />
        <GameCanvas ref={canvas} state={st} interactive={canAct} aimRef={aimRef} powerRef={powerRef} lockRef={lockRef} onPlaceCue={placeCue} onShoot={shoot} />
        <div className="side">
          <SpinPad spin={spin} setSpin={setSpin} />
          {isMouse
            ? <button className={`chip ${locked ? 'active' : ''}`} onClick={toggleLock} title="Lock aim (L)">{locked ? '🔒 Locked' : '🔓 Aim'}</button>
            : <button className={`chip ${tilt ? 'active' : ''}`} onClick={toggleTilt}>📱 Tilt</button>}
          <button className="chip" onClick={() => { setMuted(!muted); setMute(!muted); }}>{muted ? '🔇' : '🔊'}</button>
          <button className="chip" onClick={onExit}>✕ Exit</button>
          {online && <button className="chip" onClick={share}>🔗 {session.code}</button>}
        </div>
      </main>

      {canAct && !st.ballInHand && st.shots < 2 && (
        <div className="hint">{isMouse
          ? 'Move mouse to aim · press & drag back to shoot · click to lock aim · Space = power · ←/→ fine aim'
          : 'Drag on the table to aim · pull the bar down to shoot'}</div>
      )}
      {err && <div className="toast" onClick={() => setErr('')}>{err}</div>}

      {online && game.status === 'waiting' && (
        <div className="overlay">
          <div className="modal">
            {session.inviting ? <>
              <h2>Invite sent</h2>
              <div className="pulse">{session.inviting[0].toUpperCase()}</div>
              <p>Waiting for <b>{session.inviting}</b> to accept…</p>
              <p className="small">You can leave — the game will be in your list.</p>
            </> : <>
              <h2>Waiting for your friend</h2>
              <div className="bigcode">{session.code}</div>
              <p>Send them this code or link</p>
              <button className="btn primary" onClick={share}>Share invite</button>
            </>}
            <button className="btn" onClick={onExit}>Cancel</button>
          </div>
        </div>
      )}

      {online && game.status === 'over' && st.winner == null && (
        <div className="overlay"><div className="modal">
          <h2>Invite declined</h2><p>Maybe next time!</p>
          <button className="btn primary" onClick={onExit}>Back</button>
        </div></div>
      )}

      {st.winner != null && !busy && (
        <div className="overlay">
          <div className="modal">
            <h2>{st.winner === 'tie' ? "It's a tie!" : online ? (st.winner === session.me ? '🏆 You win!' : 'You lose') : `🏆 ${names[st.winner]} wins!`}</h2>
            <p>{st.message}</p>
            {st.type === 'snooker' && <p className="score-line">{st.snooker.scores[0]} – {st.snooker.scores[1]}</p>}
            <button className="btn primary" onClick={rematch}>Rematch</button>
            <button className="btn" onClick={onExit}>Exit</button>
          </div>
        </div>
      )}
    </div>
  );
}

function onBallLabel(st) {
  const t = st.snooker.target;
  if (t === 'red') return 'Red';
  if (t === 'colour') return 'Any colour';
  return SNOOKER_NAMES[t] || '—';
}

function PoolGroup({ st, i }) {
  const g = st.pool.groups[i];
  if (!g) return <div className="group">{st.turn === i ? 'Open table' : '—'}</div>;
  const left = st.balls.filter((b) => !b.potted && poolGroupIds(g).includes(b.id)).map((b) => b.id);
  return (
    <div className="group">
      <span className="glabel">{left.length ? (g === 'solids' ? 'Solids' : 'Stripes') : '8-ball'}</span>
      {left.length ? left.map((id) => <span key={id} className={`mini ${g}`} data-id={id}>{id}</span>) : <span className="mini eight">8</span>}
    </div>
  );
}
