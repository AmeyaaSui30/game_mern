import { useEffect, useRef, useState } from 'react';

// Pull-down power bar (like GamePigeon): drag down, release to shoot.
// Also mirrors power set by other inputs (mouse pull-back on the table, Space key).
export function PowerBar({ disabled, powerRef, onShoot }) {
  const [p, setP] = useState(0);
  const st = useRef(null);
  useEffect(() => {
    let raf, shown = 0;
    const tick = () => {
      if (!st.current && powerRef.current !== shown) { shown = powerRef.current; setP(shown); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const down = (e) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
    st.current = { y: e.clientY, h: e.currentTarget.getBoundingClientRect().height };
  };
  const move = (e) => {
    if (!st.current) return;
    const v = Math.max(0, Math.min(1, (e.clientY - st.current.y) / (st.current.h * 0.8)));
    powerRef.current = v; setP(v);
  };
  const up = () => {
    if (!st.current) return;
    st.current = null;
    const v = powerRef.current; powerRef.current = 0; setP(0);
    if (v > 0.02) onShoot(v);
  };
  return (
    <div className={`power ${disabled ? 'off' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="power-fill" style={{ height: `${p * 100}%` }} />
      <div className="power-cue" style={{ transform: `translateY(${p * 70}%)` }} />
      <span className="power-label">{p > 0 ? Math.round(p * 100) + '%' : 'PULL'}</span>
    </div>
  );
}

// Tap top for follow, bottom for draw
export function SpinPad({ spin, setSpin }) {
  const click = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    setSpin(Math.abs(dy) < 0.2 ? 0 : Math.max(-1, Math.min(1, -dy)));
  };
  return (
    <button className="spin" onClick={click} title="Spin: tap top = follow, bottom = draw">
      <span className="spin-dot" style={{ top: `${50 - spin * 38}%` }} />
    </button>
  );
}
