import { useEffect, useRef, useState } from 'preact/hooks';
import { getItems, img } from '../api/client.js';
import { Card, Backdrop, SIZES, GAP, SAFE_X, useSettled } from '../components/ui.jsx';
import { useKeys, clamp } from '../lib/keys.js';
import { back } from '../lib/nav.js';
import { openItem } from './Home.jsx';

const COLS = 7;
const PAGE = 98;
const ROW_STRIDE = SIZES.poster.h + 74 + 24;
const GRID_TOP = 250;

const SORTS = [
  { label: 'A–Z', sortBy: 'SortName', sortOrder: 'Ascending' },
  { label: 'Recently Added', sortBy: 'DateCreated,SortName', sortOrder: 'Descending' },
  { label: 'Release Date', sortBy: 'PremiereDate,SortName', sortOrder: 'Descending' },
  { label: 'Rating', sortBy: 'CommunityRating,SortName', sortOrder: 'Descending' },
];

function typeFor(ct) {
  return { movies: 'Movie', tvshows: 'Series', boxsets: 'BoxSet', musicvideos: 'MusicVideo' }[ct];
}

export function Library({ active, view }) {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(null);
  const [focus, setFocus] = useState(0);
  const [sortIdx, setSortIdx] = useState(0);
  const [onSort, setOnSort] = useState(false);
  const loading = useRef(false);
  const gen = useRef(0);

  const load = async (start) => {
    if (loading.current) return;
    loading.current = true;
    const g = gen.current;
    const t = typeFor(view.CollectionType);
    const s = SORTS[sortIdx];
    try {
      const r = await getItems({
        parentId: view.Id,
        startIndex: start,
        limit: PAGE,
        sortBy: s.sortBy,
        sortOrder: s.sortOrder,
        recursive: t ? true : undefined,
        includeItemTypes: t,
        fields: 'ProductionYear,Overview,Genres,OfficialRating,CommunityRating,RunTimeTicks',
      });
      if (g !== gen.current) return;
      setItems((prev) => (start === 0 ? r.Items : prev.concat(r.Items)));
      setTotal(r.TotalRecordCount);
    } catch {
      /* keep what we have */
    } finally {
      loading.current = false;
    }
  };

  useEffect(() => {
    gen.current++;
    loading.current = false;
    setItems([]);
    setTotal(null);
    setFocus(0);
    load(0);
  }, [view.Id, sortIdx]);

  // fetch the next page before the user reaches the end
  useEffect(() => {
    if (total != null && items.length < total && focus > items.length - COLS * 3) load(items.length);
  }, [focus, items.length, total]);

  useKeys((k) => {
    if (onSort) {
      if (k === 'left') setSortIdx((i) => clamp(i - 1, 0, SORTS.length - 1));
      else if (k === 'right') setSortIdx((i) => clamp(i + 1, 0, SORTS.length - 1));
      else if (k === 'down' || k === 'enter') items.length && setOnSort(false);
      else if (k === 'back') back();
      return;
    }
    const n = items.length;
    if (k === 'left') setFocus((f) => (f % COLS === 0 ? f : f - 1));
    else if (k === 'right') setFocus((f) => (f % COLS === COLS - 1 ? f : clamp(f + 1, 0, n - 1)));
    else if (k === 'up') {
      if (focus < COLS) setOnSort(true);
      else setFocus(focus - COLS);
    } else if (k === 'down') setFocus((f) => (f + COLS < n ? f + COLS : Math.floor((n - 1) / COLS) > Math.floor(f / COLS) ? n - 1 : f));
    else if (k === 'pagedown') setFocus((f) => clamp(f + COLS * 3, 0, n - 1));
    else if (k === 'pageup') setFocus((f) => clamp(f - COLS * 3, 0, n - 1));
    else if (k === 'enter' && n) openItem(items[focus]);
    else if (k === 'back') back();
    else return false;
  }, active);

  const frow = Math.floor(focus / COLS);
  const firstRow = Math.max(0, frow - 1);
  const lastRow = frow + 4;
  const sx = SIZES.poster.w + GAP;
  const cards = [];
  for (let r = firstRow; r <= lastRow; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      if (i >= items.length) break;
      cards.push(<Card key={items[i].Id} item={items[i]} variant="poster" x={c * sx} y={r * ROW_STRIDE} focused={!onSort && i === focus} />);
    }
  }
  const scroll = Math.max(0, frow - 0) * ROW_STRIDE;
  const settled = useSettled(items[focus], 650);

  return (
    <div class="screen library">
      <Backdrop shade="dim" src={settled && img(settled, "Backdrop", 1280, 60)} />
      <div class="lib-head">
        <h1>{view.Name}</h1>
        <span class="dim">{total == null ? 'Loading…' : `${total.toLocaleString()} titles`}</span>
        <div class="sorts">
          {SORTS.map((s, i) => (
            <span key={s.label} class={`chip ${i === sortIdx ? 'current' : ''} ${onSort && i === sortIdx ? 'focused' : ''}`}>
              {s.label}
            </span>
          ))}
        </div>
      </div>
      <div class="grid" style={`transform:translate3d(${SAFE_X}px,${GRID_TOP - scroll}px,0)`}>
        {cards}
      </div>
      {total === 0 && <div class="empty">Nothing here yet.</div>}
    </div>
  );
}
