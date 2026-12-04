import { useEffect, useRef, useState } from 'preact/hooks';
import { memo, epLabel, progressOf } from '../lib/format.js';
import { img } from '../api/client.js';

// ---------- sizes (1080p canvas) ----------
export const SAFE_X = 96;
export const GAP = 40;
export const SIZES = {
  poster: { w: 220, h: 330 },
  thumb: { w: 420, h: 236 },
};
export const ROW_H = { poster: 52 + 330 + 104, thumb: 52 + 236 + 104 };
export const stride = (v) => SIZES[v].w + GAP;

/** Image that fades in once decoded. No placeholder work on the CPU. */
export const Img = memo(function Img({ src, className = '' }) {
  const [ok, setOk] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    setOk(false);
    const el = ref.current;
    if (el && el.complete && el.naturalWidth) setOk(true);
  }, [src]);
  if (!src) return <div class={`img img-none ${className}`} />;
  return (
    <div class={`img ${className}`}>
      <img ref={ref} src={src} decoding="async" class={ok ? 'on' : ''} onLoad={() => setOk(true)} alt="" />
    </div>
  );
});

let markSeq = 0;
export function Mark({ size = 40 }) {
  // unique gradient id per logo: a shared id resolves to the copy on a hidden screen and renders nothing
  const gid = useRef(null);
  if (!gid.current) gid.current = "mg" + ++markSeq;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" class="mark" aria-hidden="true">
      <defs>
        <linearGradient id={gid.current} gradientUnits="userSpaceOnUse" x1="8" y1="10" x2="56" y2="58">
          <stop offset="0" stop-color="#8ea2ff" />
          <stop offset="0.55" stop-color="#b28dff" />
          <stop offset="1" stop-color="#ff8fc7" />
        </linearGradient>
      </defs>
      <path d="M8 31 C8 9 56 9 56 31 C52 34 48 31 44 34 C40 31 36 31 32 34 C28 31 24 31 20 34 C16 31 12 34 8 31 Z" fill={`url(#${gid.current})`} />
      <ellipse cx="24" cy="20" rx="7" ry="4" fill="#fff" opacity="0.35" transform="rotate(-20 24 20)" />
      <g fill="none" stroke={`url(#${gid.current})`} stroke-width="3.4" stroke-linecap="round">
        <path d="M16 35 c-2.5 6 3 10 0 17" />
        <path d="M26 36 c-2.5 7 3.5 11 0 21" />
        <path d="M38 36 c2.5 7 -3.5 11 0 21" />
        <path d="M48 35 c2.5 6 -3 10 0 17" />
      </g>
    </svg>
  );
}

function cardImage(item, variant) {
  const { w } = SIZES[variant];
  if (variant === 'thumb') {
    return img(item, 'Thumb', w) || (item.Type === 'Episode' ? img(item, 'Primary', w) : null) || img(item, 'Backdrop', w);
  }
  if (item.Type === 'Episode' || item.Type === 'Season') return img(item, 'SeriesPrimary', w);
  return img(item, 'Primary', w);
}

export function cardText(item) {
  if (item.Type === 'Episode') return [item.SeriesName || item.Name, `${epLabel(item)} · ${item.Name}`];
  if (item.Type === 'Season') return [item.SeriesName || item.Name, item.Name];
  return [item.Name, item.ProductionYear ? String(item.ProductionYear) : ''];
}

export const Card = memo(function Card({ item, variant, x, y = 0, focused }) {
  const p = progressOf(item);
  const ud = item.UserData || {};
  const [title, sub] = cardText(item);
  return (
    <div class={`card card-${variant} ${focused ? 'focused' : ''}`} style={`transform:translate3d(${x}px,${y}px,0)`}>
      <div class="card-media">
        <Img src={cardImage(item, variant)} />
        {ud.Played && <span class="badge">✓</span>}
        {!ud.Played && ud.UnplayedItemCount > 0 && <span class="badge">{ud.UnplayedItemCount > 99 ? '99+' : ud.UnplayedItemCount}</span>}
        {p > 0 && p < 100 && (
          <div class="progress">
            <div style={`transform:scaleX(${p / 100})`} />
          </div>
        )}
      </div>
      <div class="card-title">{title}</div>
      {sub && <div class="card-sub">{sub}</div>}
    </div>
  );
});

/** Horizontally sliding row. Only cards near the viewport are mounted. */
export const Row = memo(function Row({ title, items, variant, col, active }) {
  const s = stride(variant);
  const visible = Math.ceil((1920 - SAFE_X) / s) + 1;
  const from = Math.max(0, col - 2);
  const to = Math.min(items.length, col + visible + 1);
  const cards = [];
  for (let i = from; i < to; i++) cards.push(<Card key={items[i].Id} item={items[i]} variant={variant} x={i * s} focused={active && i === col} />);
  return (
    <section class={`row row-${variant} ${active ? 'active' : ''}`}>
      <h2>{title}</h2>
      <div class="track" style={`transform:translate3d(${-col * s}px,0,0)`}>
        {cards}
      </div>
    </section>
  );
});

// Darkening gradients are painted into the same layer as the image: one full-screen
// 4K layer instead of two (the TV's GPU is fill-rate bound).
const SHADES = {
  default:
    'linear-gradient(90deg, rgba(7,8,12,0.97) 0%, rgba(7,8,12,0.82) 34%, rgba(7,8,12,0.25) 70%, rgba(7,8,12,0.1) 100%),' +
    'linear-gradient(0deg, rgba(7,8,12,1) 0%, rgba(7,8,12,0.9) 42%, rgba(7,8,12,0) 72%),' +
    'linear-gradient(180deg, rgba(7,8,12,0.75) 0%, rgba(7,8,12,0) 22%)',
  dim:
    'linear-gradient(0deg, rgba(7,8,12,0.92), rgba(7,8,12,0.78)),' +
    'linear-gradient(90deg, rgba(7,8,12,0.6) 0%, rgba(7,8,12,0) 60%)',
};

/** Full-screen backdrop that cross-fades between two layers once the next image is decoded. */
export function Backdrop({ src, shade = 'default' }) {
  const [layers, setLayers] = useState([{ src: null, on: false }, { src: null, on: false }]);
  const front = useRef(0);
  useEffect(() => {
    if (!src) {
      setLayers((l) => l.map((x) => ({ ...x, on: false })));
      return;
    }
    let alive = true;
    const im = new Image();
    im.decoding = 'async';
    im.src = src;
    const show = () => {
      if (!alive) return;
      const next = 1 - front.current;
      front.current = next;
      setLayers((l) => l.map((x, i) => (i === next ? { src, on: true } : { ...x, on: false })));
    };
    (im.decode ? im.decode() : Promise.resolve()).then(show, show);
    return () => {
      alive = false;
    };
  }, [src]);
  return (
    <div class="backdrop">
      {layers.map((l, i) => (
        <div key={i} class={`bd-layer ${l.on ? 'on' : ''}`} style={l.src ? `background-image:${SHADES[shade]},${cssUrl(l.src)}` : ''} />
      ))}
    </div>
  );
}

export function Meta({ item }) {
  if (!item) return null;
  const parts = [];
  if (item.ProductionYear) parts.push(<span>{item.ProductionYear}</span>);
  if (item.OfficialRating) parts.push(<span class="pill">{item.OfficialRating}</span>);
  if (item.RunTimeTicks && item.Type !== 'Series') {
    const m = Math.round(item.RunTimeTicks / 600000000);
    parts.push(<span>{m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`}</span>);
  }
  if (item.CommunityRating) parts.push(<span class="star">★ {item.CommunityRating.toFixed(1)}</span>);
  if (item.Genres?.length) parts.push(<span class="dim">{item.Genres.slice(0, 3).join(' · ')}</span>);
  return <div class="meta">{parts}</div>;
}

/** Debounces fast-changing focus so heavy work (backdrops, text) only runs when the user pauses. */
export function useSettled(value, ms = 140) {
  const [v, set] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => set(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Safe CSS url(): escapes characters that could end the url() or the style attribute. */
export function cssUrl(u) {
  if (!u) return 'none';
  return 'url("' + String(u).replace(/["\\\n\r<>]/g, (c) => '\\' + c.charCodeAt(0).toString(16) + ' ') + '")';
}
