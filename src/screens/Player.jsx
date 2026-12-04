import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getItem, getMediaSegments, getNextEpisode, img } from '../api/client.js';
import { cssUrl } from '../components/ui.jsx';
import {
  TICKS, getPlaybackInfo, resolveSource, loadSubtitles, trickplay,
  reportStart, reportProgress, reportStopped, stopEncoding,
} from '../api/playback.js';
import { getSettings } from '../lib/settings.js';
import { pickTracks } from '../lib/lang.js';
import { useKeys, clamp } from '../lib/keys.js';
import { back, replace } from '../lib/nav.js';
import { clock, endsAt, epLabel } from '../lib/format.js';

const OSD_MS = 4000;

/** Enables one audio track inside the TV's own player (keeps direct play). Returns false if it can't. */
function switchAudioInPlace(el, x, idx) {
  const list = (x.source.MediaStreams || []).filter((s) => s.Type === 'Audio' && !s.IsExternal);
  const pos = list.findIndex((s) => s.Index === idx);
  const tracks = el.audioTracks;
  if (x.method === 'Transcode' || !tracks || tracks.length !== list.length || pos < 0) return false;
  for (let i = 0; i < tracks.length; i++) tracks[i].enabled = i === pos;
  return true;
}

function label(s) {
  return s.DisplayTitle || [s.Language, s.Codec?.toUpperCase()].filter(Boolean).join(' · ') || `Track ${s.Index}`;
}

export function Player({ active, id, start = 0 }) {
  const v = useRef(null);
  const d = useRef(null); // current playback descriptor
  const started = useRef(new Set());
  const osdTimer = useRef(null);
  const seekTimer = useRef(null);
  const seekStep = useRef(10);
  const trick = useRef(null);

  const [item, setItem] = useState(null);
  const [desc, setDesc] = useState(null);
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [time, setTime] = useState(start / TICKS);
  const [dur, setDur] = useState(0);
  const [osd, setOsd] = useState(true);
  const [seekTo, setSeekTo] = useState(null);
  const [thumb, setThumb] = useState(null);
  const [menu, setMenu] = useState(null); // { col: 0|1, idx: [a, s] }
  const [audioIndex, setAudioIndex] = useState(null);
  const [subIndex, setSubIndex] = useState(-1);
  const [cues, setCues] = useState([]);
  const [segments, setSegments] = useState([]);
  const [nextEp, setNextEp] = useState(null);
  const [upNextDismissed, setUpNextDismissed] = useState(false);
  const [toast, setToast] = useState('');

  const flash = (msg) => {
    setToast(msg);
    clearTimeout(flash.t);
    flash.t = setTimeout(() => setToast(''), 2500);
  };
  const showOsd = () => {
    setOsd(true);
    clearTimeout(osdTimer.current);
    osdTimer.current = setTimeout(() => {
      if (!v.current?.paused) setOsd(false);
    }, OSD_MS);
  };

  const body = () => {
    const x = d.current;
    const el = v.current;
    if (!x || !el) return null;
    return {
      ItemId: id,
      MediaSourceId: x.mediaSourceId,
      PlaySessionId: x.playSessionId,
      PositionTicks: Math.round(el.currentTime * TICKS),
      IsPaused: el.paused,
      PlayMethod: x.method,
      AudioStreamIndex: x.audioIndex ?? undefined,
      SubtitleStreamIndex: x.subIndex ?? -1,
      CanSeek: true,
    };
  };

  const teardown = (final) => {
    const x = d.current;
    const b = body();
    if (final && b) reportStopped(b);
    if (x?.method === 'Transcode') stopEncoding(x.playSessionId);
  };

  async function load({ at = 0, audio, sub, force = false, it } = {}) {
    const el = v.current;
    setWaiting(true);
    setError('');
    try {
      const ask = (o) =>
        getPlaybackInfo(id, {
          startTicks: Math.round(at * TICKS),
          audioIndex: o.audio ?? undefined,
          subIndex: o.sub ?? undefined,
          mediaSourceId: d.current?.mediaSourceId,
          forceTranscode: o.force,
        });
      let info = await ask({ audio, sub, force });
      if (info.ErrorCode) throw new Error(info.ErrorCode);
      let x = resolveSource(id, info, d.current?.mediaSourceId);
      let pendingAudio = null;

      // First start: apply the language preferences from Settings.
      if (audio === undefined && sub === undefined) {
        const pick = pickTracks(x.source, getSettings());
        const streams = x.source.MediaStreams || [];
        const audioChange = pick.audio != null && pick.audio !== (x.source.DefaultAudioStreamIndex ?? pick.audio);
        const subStream = streams.find((s) => s.Index === pick.sub);
        const needsBurn = subStream?.DeliveryMethod === 'Encode';
        const canSwitchInPlace = x.method !== 'Transcode' && 'audioTracks' in HTMLMediaElement.prototype;
        if (needsBurn || (audioChange && !canSwitchInPlace)) {
          // let the server prepare the stream with the right tracks (video is still copied when possible)
          info = await ask({ audio: pick.audio, sub: pick.sub, force: audioChange && x.method !== 'Transcode' });
          if (info.ErrorCode) throw new Error(info.ErrorCode);
          x = resolveSource(id, info, d.current?.mediaSourceId);
        } else if (audioChange) {
          pendingAudio = pick.audio; // switched inside the TV's player once the file opens
        }
        audio = pick.audio;
        sub = pick.sub;
      }
      x.audioIndex = audio ?? x.source.DefaultAudioStreamIndex ?? null;
      x.subIndex = sub ?? x.source.DefaultSubtitleStreamIndex ?? -1;
      x.burn = x.method === 'Transcode' && /SubtitleMethod=Encode/i.test(x.source.TranscodingUrl || '');
      x.forced = force;
      teardown(false);
      d.current = x;
      setDesc(x);
      setAudioIndex(x.audioIndex);
      setSubIndex(x.subIndex);
      el.src = x.url;
      el.load();
      const onMeta = () => {
        el.removeEventListener('loadedmetadata', onMeta);
        if (pendingAudio != null && !switchAudioInPlace(el, x, pendingAudio)) {
          // the TV couldn't switch tracks itself: have the server send the right audio
          load({ at: at || el.currentTime, audio: pendingAudio, sub: x.subIndex, force: true, it });
          return;
        }
        if (at > 1) el.currentTime = at;
        el.play().catch(() => {});
      };
      el.addEventListener('loadedmetadata', onMeta);
      if (!started.current.has(x.playSessionId)) {
        started.current.add(x.playSessionId);
        setTimeout(() => {
          const b = body();
          if (b) reportStart(b);
        }, 800);
      }
      if (it && !trick.current) trick.current = trickplay(it, x.mediaSourceId);
    } catch (e) {
      setError(e.message || String(e));
      setWaiting(false);
    }
  }

  // initial load
  useEffect(() => {
    let alive = true;
    getItem(id)
      .then((it) => {
        if (!alive) return;
        setItem(it);
        load({ at: start / TICKS, it });
        getNextEpisode(it).then((n) => alive && setNextEp(n)).catch(() => {});
      })
      .catch((e) => setError(e.message));
    getMediaSegments(id).then((s) => alive && setSegments(s));
    showOsd();
    const iv = setInterval(() => {
      const b = body();
      if (b && !v.current.paused) reportProgress(b);
    }, 10000);
    return () => {
      alive = false;
      clearInterval(iv);
      clearTimeout(osdTimer.current);
      clearTimeout(seekTimer.current);
      teardown(true);
      trick.current?.release();
      const el = v.current;
      if (el) {
        el.removeAttribute('src');
        el.load();
      }
    };
  }, [id]);

  // video events
  useEffect(() => {
    const el = v.current;
    const h = {
      play: () => setPaused(false),
      pause: () => {
        setPaused(true);
        setOsd(true);
        const b = body();
        if (b) reportProgress(b);
      },
      playing: () => setWaiting(false),
      waiting: () => setWaiting(true),
      seeked: () => setWaiting(false),
      canplay: () => setWaiting(false),
      timeupdate: () => setTime(el.currentTime),
      durationchange: () => setDur(isFinite(el.duration) ? el.duration : 0),
      ended: () => {
        if (nextEpRef.current && getSettings().autoplayNext) replace('player', { id: nextEpRef.current.Id, start: 0 });
        else back();
      },
      error: () => {
        const x = d.current;
        if (!x || !el.error || el.error.code === 1) return;
        if (x.method !== 'Transcode') {
          flash('Direct play failed — transcoding');
          load({ at: el.currentTime || start / TICKS, audio: x.audioIndex, sub: x.subIndex, force: true });
        } else setError('This file could not be played.');
      },
    };
    for (const k in h) el.addEventListener(k, h[k]);
    return () => {
      for (const k in h) el.removeEventListener(k, h[k]);
    };
  }, []);
  const nextEpRef = useRef(null);
  nextEpRef.current = nextEp;

  // subtitles: own parser + overlay (cheap, consistent on every TV)
  useEffect(() => {
    setCues([]);
    const x = desc;
    if (!x || x.burn || subIndex < 0) return;
    const s = x.source.MediaStreams?.find((m) => m.Index === subIndex && m.Type === 'Subtitle');
    if (!s || s.DeliveryMethod === 'Encode') return;
    let alive = true;
    loadSubtitles(id, x.mediaSourceId, subIndex)
      .then((c) => alive && setCues(c))
      .catch(() => flash('Subtitles unavailable'));
    return () => (alive = false);
  }, [desc, subIndex]);

  const total = dur || (item?.RunTimeTicks ? item.RunTimeTicks / TICKS : 0);
  const shown = seekTo ?? time;

  // current subtitle cue (binary search)
  const cueText = useMemo(() => {
    if (!cues.length) return '';
    let lo = 0;
    let hi = cues.length - 1;
    let hit = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (cues[m].start <= time) {
        hit = m;
        lo = m + 1;
      } else hi = m - 1;
    }
    const out = [];
    for (let i = hit; i >= 0 && i > hit - 4; i--) if (cues[i].end > time) out.unshift(cues[i].text);
    return out.join('\n');
  }, [cues, Math.floor(time * 4)]);

  // intro / outro segments
  const t = time * TICKS;
  const skipSeg = segments.find((s) => (s.Type === 'Intro' || s.Type === 'Recap') && t >= s.StartTicks && t < s.EndTicks - 2 * TICKS);
  const inOutro = segments.some((s) => s.Type === 'Outro' && t >= s.StartTicks);
  useEffect(() => {
    if (skipSeg && skipSeg.Type === 'Intro' && getSettings().autoSkipIntro) {
      v.current.currentTime = skipSeg.EndTicks / TICKS;
      flash('Skipped intro');
    }
  }, [skipSeg?.Id]);
  const remaining = total - time;
  const showUpNext = !!nextEp && !upNextDismissed && total > 120 && (inOutro || remaining < 25);

  // trickplay thumbnail for the pending seek target
  useEffect(() => {
    const tp = trick.current;
    if (seekTo == null || !tp) {
      setThumb(null);
      return;
    }
    const i = Math.min(tp.ThumbnailCount - 1, Math.floor((seekTo * 1000) / tp.Interval));
    const per = tp.TileWidth * tp.TileHeight;
    const sheet = Math.floor(i / per);
    const within = i % per;
    const scale = 360 / tp.Width;
    let alive = true;
    tp.sheet(sheet)
      .then(
        (url) =>
          alive &&
          setThumb({
            url,
            w: tp.Width * scale,
            h: tp.Height * scale,
            x: -(within % tp.TileWidth) * tp.Width * scale,
            y: -Math.floor(within / tp.TileWidth) * tp.Height * scale,
            bw: tp.Width * tp.TileWidth * scale,
            bh: tp.Height * tp.TileHeight * scale,
          }),
      )
      .catch(() => {});
    return () => (alive = false);
  }, [seekTo == null ? null : Math.floor(seekTo / 5)]);

  const streams = desc?.source.MediaStreams || [];
  const audios = streams.filter((s) => s.Type === 'Audio');
  const subs = streams.filter((s) => s.Type === 'Subtitle');
  const menuCols = [
    { title: 'Audio', items: audios.map((s) => ({ id: s.Index, label: label(s) })), current: audioIndex },
    { title: 'Subtitles', items: [{ id: -1, label: 'Off' }, ...subs.map((s) => ({ id: s.Index, label: label(s), hint: s.DeliveryMethod === 'Encode' ? 'burn-in' : '' }))], current: subIndex },
  ];

  function pickAudio(idx) {
    const el = v.current;
    const x = d.current;
    if (!x || idx === x.audioIndex) return;
    if (switchAudioInPlace(el, x, idx)) {
      x.audioIndex = idx;
      setAudioIndex(idx);
      return;
    }
    // A direct stream always carries the file's default track, so ask the server to send this one.
    load({ at: el.currentTime, audio: idx, sub: x.subIndex, force: x.forced || x.method !== 'Transcode' });
  }
  function pickSub(idx) {
    const x = d.current;
    if (!x) return;
    const s = x.source.MediaStreams.find((m) => m.Index === idx);
    if ((s && s.DeliveryMethod === 'Encode') || x.burn) {
      load({ at: v.current.currentTime, audio: x.audioIndex, sub: idx, force: x.forced });
      return;
    }
    x.subIndex = idx;
    setSubIndex(idx);
  }

  function queueSeek(delta, repeat) {
    const el = v.current;
    if (!total) return;
    seekStep.current = repeat ? Math.min(seekStep.current + 5, 90) : 10;
    const base = seekTo ?? el.currentTime;
    const target = clamp(base + Math.sign(delta) * seekStep.current, 0, total - 2);
    setSeekTo(target);
    showOsd();
    clearTimeout(seekTimer.current);
    seekTimer.current = setTimeout(() => {
      el.currentTime = target;
      setSeekTo(null);
      seekStep.current = 10;
    }, 700);
  }

  useKeys((k, e) => {
    const el = v.current;
    if (menu) {
      const col = menuCols[menu.col];
      if (k === 'up') setMenu({ ...menu, idx: menu.idx.map((x, i) => (i === menu.col ? clamp(x - 1, 0, col.items.length - 1) : x)) });
      else if (k === 'down') setMenu({ ...menu, idx: menu.idx.map((x, i) => (i === menu.col ? clamp(x + 1, 0, col.items.length - 1) : x)) });
      else if (k === 'left' || k === 'right') setMenu({ ...menu, col: menu.col ? 0 : 1 });
      else if (k === 'enter') {
        const it = col.items[menu.idx[menu.col]];
        if (it) (menu.col === 0 ? pickAudio : pickSub)(it.id);
        setMenu(null);
      } else if (k === 'back') setMenu(null);
      return;
    }
    if (k === 'back') {
      if (seekTo != null) {
        clearTimeout(seekTimer.current);
        setSeekTo(null);
        return;
      }
      return back();
    }
    if (showUpNext && k === 'enter') return replace('player', { id: nextEp.Id, start: 0 });
    if (skipSeg && !osd && k === 'enter') {
      el.currentTime = skipSeg.EndTicks / TICKS;
      return;
    }
    switch (k) {
      case 'enter':
      case 'playpause':
        el.paused ? el.play().catch(() => {}) : el.pause();
        showOsd();
        break;
      case 'play':
        el.play().catch(() => {});
        showOsd();
        break;
      case 'pause':
        el.pause();
        break;
      case 'stop':
        back();
        break;
      case 'left':
        queueSeek(-1, e.repeat);
        break;
      case 'right':
        queueSeek(1, e.repeat);
        break;
      case 'rw':
        queueSeek(-1, true);
        break;
      case 'ff':
        queueSeek(1, true);
        break;
      case 'up': {
        const ai = Math.max(0, audios.findIndex((s) => s.Index === audioIndex));
        const si = Math.max(0, menuCols[1].items.findIndex((s) => s.id === subIndex));
        setMenu({ col: audios.length > 1 ? 0 : 1, idx: [ai, si] });
        setOsd(true);
        break;
      }
      case 'down':
        osd ? setOsd(false) : showOsd();
        break;
      default:
        return false;
    }
  }, active);

  const title = item?.Type === 'Episode' ? item.SeriesName : item?.Name;
  const sub = item?.Type === 'Episode' ? `${epLabel(item)} · ${item.Name}` : item?.ProductionYear;
  const pct = total ? clamp(shown / total, 0, 1) : 0;
  const method = desc && (desc.method !== 'Transcode' ? 'Direct Play' : desc.audioOnly ? 'Direct video · audio converted' : 'Transcoding');

  return (
    <div class={`screen player ${osd || menu ? 'osd-on' : ''}`}>
      <video ref={v} class="video" preload="auto" />
      {cueText && (
        <div class={`subs ${osd ? 'lifted' : ''}`} style={`font-size:${(46 * getSettings().subtitleSize) / 100}px`}>
          {cueText.split('\n').map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </div>
      )}
      {(waiting || !desc) && !error && (
        <div class="spinner-wrap">
          {!desc && item && <div class="player-poster" style={`background-image:${cssUrl(img(item, "Backdrop", 1280, 60))}`} />}
          <div class="spinner" />
        </div>
      )}
      {error && (
        <div class="player-error">
          <h2>Playback failed</h2>
          <p>{error}</p>
          <p class="dim">Press Back to return</p>
        </div>
      )}
      {toast && <div class="toast">{toast}</div>}

      <div class="osd-top">
        <div>
          <div class="osd-title">{title}</div>
          {sub && <div class="osd-sub">{sub}</div>}
        </div>
        {method && <span class={`pill ${desc.method !== 'Transcode' ? 'good' : desc.audioOnly ? 'soft' : 'warn'}`}>{method}</span>}
      </div>

      <div class="osd-bottom">
        {seekTo != null && thumb && (
          <div class="seek-thumb" style={`left:${96 + pct * 1728}px;width:${thumb.w}px;height:${thumb.h}px;background-image:${cssUrl(thumb.url)};background-position:${thumb.x}px ${thumb.y}px;background-size:${thumb.bw}px ${thumb.bh}px`} />
        )}
        <div class="bar">
          <div class="bar-fill" style={`transform:scaleX(${pct})`} />
          <div class="bar-knob" style={`transform:translate3d(${pct * 1728}px,0,0)`} />
        </div>
        <div class="osd-row">
          <span class="time">
            {paused ? '❚❚  ' : ''}
            {clock(shown)} <span class="dim">/ {clock(total)}</span>
          </span>
          <span class="dim">{total ? `Ends at ${endsAt(total - shown)}` : ''}</span>
          <span class="hints dim">▲ Audio & subtitles   ◀ ▶ Seek   OK Play/Pause</span>
        </div>
      </div>

      {skipSeg && !getSettings().autoSkipIntro && (
        <div class={`skip ${!osd ? 'focused' : ''}`}>Skip {skipSeg.Type === 'Recap' ? 'recap' : 'intro'} ›</div>
      )}

      {showUpNext && (
        <div class="upnext">
          <div class="upnext-img" style={`background-image:${cssUrl(img(nextEp, "Primary", 400))}`} />
          <div>
            <div class="dim small">Up next{remaining > 0 ? ` in ${Math.ceil(remaining)}s` : ''}</div>
            <div class="upnext-title">
              {epLabel(nextEp)} · {nextEp.Name}
            </div>
            <div class="btn primary focused small">▶ Play now</div>
          </div>
        </div>
      )}

      {menu && (
        <div class="track-menu">
          {menuCols.map((c, ci) => (
            <div key={c.title} class={`tm-col ${menu.col === ci ? 'active' : ''}`}>
              <h3>{c.title}</h3>
              {c.items.length === 0 && <div class="dim">None</div>}
              {c.items.map((x, i) => (
                <div key={x.id} class={`tm-item ${menu.col === ci && menu.idx[ci] === i ? 'focused' : ''} ${x.id === c.current ? 'current' : ''}`}>
                  <span class="tm-check">{x.id === c.current ? '✓' : ''}</span>
                  {x.label}
                  {x.hint && <span class="dim small"> · {x.hint}</span>}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
