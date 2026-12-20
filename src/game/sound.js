// Tiny synthesized sound effects (no audio files). Muted state persists in localStorage.
let ctx = null, last = 0;
export const sound = { muted: localStorage.getItem('mg_mute') === '1' };
export function setMuted(m) { sound.muted = m; localStorage.setItem('mg_mute', m ? '1' : '0'); }

function ac() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function blip(freq, dur, vol, type = 'sine') {
  const a = ac(); if (!a) return;
  const t = a.currentTime, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * 0.5, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur);
}

export function sfx(kind, v = 1) {
  if (sound.muted) return;
  const now = performance.now();
  if (kind !== 'pot' && now - last < 25) return; // avoid clicking storms on the break
  last = now;
  if (kind === 'hit') blip(1800 + Math.random() * 400, 0.05, Math.min(0.5, v / 20), 'triangle');
  else if (kind === 'rail') blip(180, 0.08, Math.min(0.3, v / 30));
  else if (kind === 'pot') { blip(320, 0.18, 0.35); setTimeout(() => blip(140, 0.2, 0.25), 60); }
  else if (kind === 'cue') blip(900, 0.06, Math.min(0.6, 0.15 + v * 0.4), 'square');
  else if (kind === 'turn') { blip(660, 0.12, 0.2); setTimeout(() => blip(990, 0.15, 0.2), 110); }
}
