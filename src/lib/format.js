import { TICKS } from '../api/playback.js';

export function runtime(ticks) {
  if (!ticks) return '';
  const m = Math.round(ticks / TICKS / 60);
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}
export function clock(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return (h ? h + ':' : '') + mm + ':' + String(s).padStart(2, '0');
}
export function endsAt(remainingSec) {
  const d = new Date(Date.now() + remainingSec * 1000);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
export function epLabel(i) {
  if (i?.Type !== 'Episode') return '';
  return `S${i.ParentIndexNumber ?? '?'}:E${i.IndexNumber ?? '?'}`;
}
export function progressOf(i) {
  const u = i?.UserData;
  if (!u) return 0;
  if (u.PlayedPercentage) return u.PlayedPercentage;
  if (u.PlaybackPositionTicks && i.RunTimeTicks) return (u.PlaybackPositionTicks / i.RunTimeTicks) * 100;
  return 0;
}
/** Shallow-compare memo without pulling in preact/compat. */
import { Component, h } from 'preact';
export function memo(C) {
  class M extends Component {
    shouldComponentUpdate(n) {
      const p = this.props;
      for (const k in n) if (n[k] !== p[k]) return true;
      for (const k in p) if (!(k in n)) return true;
      return false;
    }
    render(p) {
      return h(C, p);
    }
  }
  return M;
}
