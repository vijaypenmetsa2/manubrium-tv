import { useEffect, useState } from 'preact/hooks';
import { getItem, getSeasons, getEpisodes, getSeriesNextUp, setPlayed, setFavorite, img } from '../api/client.js';
import { getPlaybackInfo, resolveSource, afterPlaybackSaved } from '../api/playback.js';
import { Backdrop, Meta, Img, SIZES, GAP, SAFE_X } from '../components/ui.jsx';
import { useKeys, clamp } from '../lib/keys.js';
import { back } from '../lib/nav.js';
import { epLabel, progressOf, runtime, memo } from '../lib/format.js';
import { playItem } from './Home.jsx';

const EP = SIZES.thumb;
const EP_STRIDE = EP.w + GAP;

const Episode = memo(function Episode({ ep, x, focused }) {
  const p = progressOf(ep);
  return (
    <div class={`card card-thumb ${focused ? 'focused' : ''}`} style={`transform:translate3d(${x}px,0,0)`}>
      <div class="card-media">
        <Img src={img(ep, 'Primary', EP.w) || img(ep, 'Thumb', EP.w)} />
        {ep.UserData?.Played && <span class="badge">✓</span>}
        {p > 0 && p < 100 && (
          <div class="progress">
            <div style={`transform:scaleX(${p / 100})`} />
          </div>
        )}
      </div>
      <div class="card-title">
        {ep.IndexNumber != null ? `${ep.IndexNumber}. ` : ''}
        {ep.Name}
      </div>
      <div class="card-sub">{runtime(ep.RunTimeTicks)}</div>
    </div>
  );
});

function PlayBadge({ item }) {
  const [m, setM] = useState(null);
  useEffect(() => {
    let alive = true;
    getPlaybackInfo(item.Id)
      .then((i) => alive && setM(resolveSource(item.Id, i)))
      .catch(() => {});
    return () => (alive = false);
  }, [item.Id]);
  if (!m) return null;
  if (m.method !== 'Transcode') return <span class="pill good">⚡ Direct Play</span>;
  if (m.audioOnly) return <span class="pill soft">⚡ Direct video · audio converted</span>;
  return <span class="pill warn">Transcode</span>;
}

export function Details({ active, id, seasonId }) {
  const [item, setItem] = useState(null);
  const [seasons, setSeasons] = useState([]);
  const [season, setSeason] = useState(null);
  const [episodes, setEpisodes] = useState(null);
  const [nextUp, setNextUp] = useState(null);
  const [zone, setZone] = useState(0); // 0 buttons, 1 seasons, 2 episodes
  const [btn, setBtn] = useState(0);
  const [ep, setEp] = useState(0);

  const refresh = () =>
    getItem(id).then((it) => {
      setItem(it);
      if (it.Type === 'Series') getSeriesNextUp(it.Id).then(setNextUp).catch(() => {});
      return it;
    });

  useEffect(() => {
    refresh().then((it) => {
      if (it.Type !== 'Series') return;
      getSeasons(it.Id).then((r) => {
        const list = r.Items || [];
        setSeasons(list);
        const pick = list.findIndex((s) => s.Id === seasonId);
        const firstUnwatched = list.findIndex((s) => !s.UserData?.Played && s.IndexNumber > 0);
        setSeason(pick >= 0 ? pick : firstUnwatched >= 0 ? firstUnwatched : 0);
      });
    });
  }, [id]);

  // refresh watched state when coming back from the player
  useEffect(() => {
    if (active && item) {
      afterPlaybackSaved().then(() => {
        refresh();
        if (seasons[season]) getEpisodes(item.Id, seasons[season].Id).then((r) => setEpisodes(r.Items || []));
      });
    }
  }, [active]);

  useEffect(() => {
    if (!item || season == null || !seasons[season]) return;
    setEpisodes(null);
    getEpisodes(item.Id, seasons[season].Id).then((r) => {
      const list = r.Items || [];
      setEpisodes(list);
      const resumeAt = list.findIndex((e) => !e.UserData?.Played);
      setEp(resumeAt >= 0 ? resumeAt : 0);
    });
  }, [season, seasons]);

  const isSeries = item?.Type === 'Series';
  const ud = item?.UserData || {};
  const resume = ud.PlaybackPositionTicks || 0;
  const buttons = [];
  if (!item) {
    /* still loading */
  } else if (isSeries) {
    if (nextUp) buttons.push({ label: `▶  ${progressOf(nextUp) ? 'Resume' : 'Play'} ${epLabel(nextUp)}`, run: () => playItem(nextUp), primary: true });
  } else {
    buttons.push({ label: resume ? `▶  Resume` : '▶  Play', run: () => playItem(item), primary: true });
    if (resume) buttons.push({ label: '↺  From Start', run: () => playItem(item, true) });
  }
  if (item) buttons.push({
    label: ud.Played ? '✓  Watched' : '○  Mark Watched',
    run: async () => {
      await setPlayed(item.Id, !ud.Played).catch(() => {});
      refresh();
    },
  });
  if (item) buttons.push({
    label: ud.IsFavorite ? '♥  Favorite' : '♡  Favorite',
    run: async () => {
      await setFavorite(item.Id, !ud.IsFavorite).catch(() => {});
      refresh();
    },
  });
  const b = clamp(btn, 0, buttons.length - 1);
  const zones = isSeries ? 3 : 1;
  const eps = episodes || [];

  useKeys((k) => {
    if (k === 'back') return back();
    if (!item) return;
    if (k === 'up') return setZone((z) => Math.max(0, z - 1));
    if (k === 'down') return setZone((z) => Math.min(zones - 1, z + 1 === 2 && !eps.length ? z : z + 1));
    if (zone === 0) {
      if (k === 'left') setBtn(clamp(b - 1, 0, buttons.length - 1));
      else if (k === 'right') setBtn(clamp(b + 1, 0, buttons.length - 1));
      else if (k === 'enter') buttons[b].run();
      else if (k === 'play' || k === 'playpause') buttons[0].primary && buttons[0].run();
      else return false;
    } else if (zone === 1) {
      if (k === 'left') setSeason((s) => clamp(s - 1, 0, seasons.length - 1));
      else if (k === 'right') setSeason((s) => clamp(s + 1, 0, seasons.length - 1));
      else if (k === 'enter') eps.length && setZone(2);
      else return false;
    } else {
      if (k === 'left') setEp((e) => clamp(e - 1, 0, eps.length - 1));
      else if (k === 'right') setEp((e) => clamp(e + 1, 0, eps.length - 1));
      else if (k === 'enter' || k === 'play' || k === 'playpause') eps[ep] && playItem(eps[ep]);
      else return false;
    }
  }, active);

  if (!item) return <div class="screen details"><div class="empty">Loading…</div></div>;

  const focusEp = zone === 2 ? eps[ep] : null;
  const logo = item.Type !== 'Episode' && img(item, 'Logo', 640);
  const poster = img(item, item.Type === 'Episode' ? 'SeriesPrimary' : 'Primary', 300);
  const visible = Math.ceil((1920 - SAFE_X) / EP_STRIDE) + 1;
  const epCards = [];
  for (let i = Math.max(0, ep - 2); i < Math.min(eps.length, ep + visible + 1); i++)
    epCards.push(<Episode key={eps[i].Id} ep={eps[i]} x={i * EP_STRIDE} focused={zone === 2 && i === ep} />);

  return (
    <div class={`screen details ${isSeries ? 'is-series' : ''} zone-${zone}`}>
      <Backdrop src={img(item, 'Backdrop', 1280, 70)} />
      <div class="details-top">
        {!isSeries && <Img src={poster} className="details-poster" />}
        <div class="details-info">
          {item.Type === 'Episode' && (
            <div class="eyebrow">
              <span class="eyebrow-series">{item.SeriesName}</span>
              <span class="eyebrow-ep">
                Season {item.ParentIndexNumber} <i /> Episode {item.IndexNumber}
              </span>
            </div>
          )}
          {logo ? <img class="details-logo" src={logo} alt="" /> : <h1 class="details-title">{item.Name}</h1>}
          <Meta item={item} />
          {!isSeries && (
            <div class="meta">
              <PlayBadge item={item} />
            </div>
          )}
          {focusEp ? (
            <div class="ep-focus" key={focusEp.Id}>
              <div class="ep-focus-title">
                {epLabel(focusEp)} · {focusEp.Name}
              </div>
              <p class="overview">{focusEp.Overview || 'No description.'}</p>
            </div>
          ) : (
            <p class="overview">{item.Overview}</p>
          )}
        </div>
      </div>
      <div class="details-lower">
        <div class="buttons">
          {buttons.map((x, i) => (
            <div key={i} class={`btn ${x.primary ? 'primary' : ''} ${zone === 0 && i === b ? 'focused' : ''}`}>
              {x.label}
            </div>
          ))}
        </div>
        {isSeries && (
          <>
            <div class="seasons">
              {seasons.map((s, i) => (
                <div key={s.Id} class={`chip ${i === season ? 'current' : ''} ${zone === 1 && i === season ? 'focused' : ''}`}>
                  {s.Name}
                  {s.UserData?.Played ? ' ✓' : ''}
                </div>
              ))}
            </div>
            <div class="ep-row">
              <div class="track" style={`transform:translate3d(${-ep * EP_STRIDE}px,0,0)`}>
                {episodes === null ? <div class="empty small">Loading episodes…</div> : epCards}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
