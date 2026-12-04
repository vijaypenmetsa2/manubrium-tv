import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getResume, getNextUp, getLatest, img, getAuth } from '../api/client.js';
import { Avatar } from '../components/Accounts.jsx';
import { afterPlaybackSaved } from '../api/playback.js';
import { Row, Backdrop, Meta, Mark, ROW_H, useSettled } from '../components/ui.jsx';
import { useKeys, clamp } from '../lib/keys.js';
import { push } from '../lib/nav.js';
import { epLabel } from '../lib/format.js';

export function openItem(item) {
  if (item.Type === 'Season') push('details', { id: item.SeriesId, seasonId: item.Id });
  else push('details', { id: item.Id });
}
export function playItem(item, fromStart = false) {
  push('player', { id: item.Id, start: fromStart ? 0 : item.UserData?.PlaybackPositionTicks || 0 });
}

const NAV_ROW = -1;
const ROWS_TOP = 600;
const CLIP_PAD = 4; // the row title (52px) above each row leaves room for the focused card's lift

export function NavBar({ items, focus }) {
  return (
    <header class="nav">
      <div class="brand">
        <Mark size={44} />
        <span>Manubrium</span>
      </div>
      <div class="nav-items">
        {items.map((n, i) =>
          n.profile ? null : (
            <div key={n.key} class={`nav-pill ${focus === i ? 'focused' : ''} ${n.current ? 'current' : ''}`}>
              {n.label}
            </div>
          ),
        )}
      </div>
      {/* profile button: your avatar + name; OK opens "Who's watching?" */}
      <div class={`nav-profile ${focus === items.length - 1 ? 'focused' : ''}`}>
        <Avatar account={getAuth()} size={46} />
        <span>{getAuth()?.userName}</span>
      </div>
    </header>
  );
}

export function navItems(views, current) {
  return [
    { key: 'home', label: 'Home', current: current === 'home' },
    ...views
      .filter((v) => ['movies', 'tvshows', 'boxsets', 'homevideos', 'musicvideos', undefined].includes(v.CollectionType))
      .map((v) => ({ key: v.Id, label: v.Name, view: v, current: current === v.Id })),
    { key: 'settings', label: 'Settings', current: current === 'settings' },
    { key: 'profile', label: 'Profile', profile: true },
  ];
}

export function activateNav(n) {
  if (n.key === 'home') return;
  if (n.key === 'profile') return window.dispatchEvent(new Event('mtv:switch-account'));
  if (n.key === 'settings') push('settings');
  else push('library', { view: n.view });
}

export function Home({ active, views }) {
  const [rows, setRows] = useState([]);
  const [row, setRow] = useState(0);
  const [cols, setCols] = useState({});
  const [navFocus, setNavFocus] = useState(0);
  const nav = useMemo(() => navItems(views, 'home'), [views]);

  // Rows are kept in a keyed map and merged in place, so a refresh never blanks the screen.
  const loaded = useRef({});
  const order = useRef([]);
  const commit = () => setRows(order.current.map((k) => loaded.current[k]).filter((r) => r && r.items.length));
  const loadRow = (key, p, title, variant, playDirect) =>
    p
      .then((items) => {
        loaded.current[key] = { key, title, items: items || [], variant, playDirect };
        commit();
      })
      .catch(() => {});
  const loadPersonal = () =>
    Promise.all([
      loadRow('resume', getResume().then((r) => r.Items), 'Continue Watching', 'thumb', true),
      loadRow('nextup', getNextUp().then((r) => r.Items), 'Next Up', 'thumb', true),
    ]);

  // Continue Watching / Next Up load once, straight away; "Recently Added" rows follow the library list.
  useEffect(() => {
    order.current = ['resume', 'nextup'];
    loadPersonal();
  }, []);
  useEffect(() => {
    const libs = views.filter((v) => ['movies', 'tvshows'].includes(v.CollectionType));
    order.current = ['resume', 'nextup', ...libs.map((v) => 'latest-' + v.Id)];
    commit();
    for (const v of libs) loadRow('latest-' + v.Id, getLatest(v.Id), `Recently Added in ${v.Name}`, 'poster', false);
  }, [views]);

  // Coming back to Home (e.g. after watching): wait until the server has saved where
  // playback stopped, then reload Continue Watching / Next Up and jump back to their start.
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) {
      afterPlaybackSaved().then(() =>
        loadPersonal().then(() => setCols((c) => ({ ...c, resume: 0, nextup: 0 }))),
      );
    }
    wasActive.current = active;
  }, [active]);

  const inNav = row === NAV_ROW;
  const cur = rows[clamp(row, 0, rows.length - 1)];
  const col = cur ? clamp(cols[cur.key] || 0, 0, cur.items.length - 1) : 0;
  const focusedItem = !inNav && cur ? cur.items[col] : rows[0]?.items[cols[rows[0]?.key] || 0];
  const settled = useSettled(focusedItem, 420);

  useKeys((k) => {
    if (inNav) {
      if (k === 'left') setNavFocus((f) => clamp(f - 1, 0, nav.length - 1));
      else if (k === 'right') setNavFocus((f) => clamp(f + 1, 0, nav.length - 1));
      else if (k === 'down' && rows.length) setRow(0);
      else if (k === 'enter') activateNav(nav[navFocus]);
      else return false;
      return;
    }
    if (!cur) {
      if (k === 'up') setRow(NAV_ROW);
      return;
    }
    if (k === 'left') setCols((c) => ({ ...c, [cur.key]: clamp(col - 1, 0, cur.items.length - 1) }));
    else if (k === 'right') setCols((c) => ({ ...c, [cur.key]: clamp(col + 1, 0, cur.items.length - 1) }));
    else if (k === 'up') setRow(row === 0 ? NAV_ROW : row - 1);
    else if (k === 'down') setRow(clamp(row + 1, 0, rows.length - 1));
    else if (k === 'enter') (cur.playDirect ? playItem : openItem)(cur.items[col]);
    else if (k === 'play' || k === 'playpause') playItem(cur.items[col]);
    else if (k === 'back') return false;
    else return false;
  }, active);

  // vertical offset: focused row sits at ROWS_TOP; rows above fade out
  let offset = 0;
  const fr = inNav ? 0 : row;
  for (let i = 0; i < fr; i++) offset += ROW_H[rows[i].variant];

  const logo = settled && img(settled, 'Logo', 600);
  const sub = settled?.Type === 'Episode' ? `${epLabel(settled)} · ${settled.Name}` : settled?.Type === 'Season' ? settled.Name : null;

  return (
    <div class="screen home">
      <Backdrop src={settled && img(settled, 'Backdrop', 1280, 70)} />
      <NavBar items={nav} focus={inNav ? navFocus : -1} />
      <div class="hero" key={settled?.Id}>
        {logo ? <img class="hero-logo" src={logo} alt="" /> : <h1 class="hero-title">{settled ? settled.SeriesName || settled.Name : ''}</h1>}
        {sub && <div class="hero-sub">{sub}</div>}
        <Meta item={settled} />
        {settled?.Overview && <p class="hero-overview">{settled.Overview}</p>}
      </div>
      {/* Rows slide up under a clip edge (no per-row fades: those create GPU layers mid-animation).
          All rows stay mounted so nothing new has to be drawn while sliding. */}
      <div class="rows-clip" style={`top:${ROWS_TOP - CLIP_PAD}px`}>
        <div class="rows" style={`transform:translate3d(0,${CLIP_PAD - offset}px,0)`}>
          {rows.map((r, i) => (
            <Row key={r.key} title={r.title} items={r.items} variant={r.variant} col={clamp(cols[r.key] || 0, 0, r.items.length - 1)} active={!inNav && i === row} />
          ))}
          {!rows.length && <div class="empty">Loading…</div>}
        </div>
      </div>
    </div>
  );
}
