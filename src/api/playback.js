import { request, buildUrl, getAuth, deviceId, authHeader } from './client.js';
import { deviceProfile } from './profile.js';
import { getSettings } from '../lib/settings.js';

export const TICKS = 10_000_000;

export function getPlaybackInfo(itemId, { startTicks = 0, audioIndex, subIndex, mediaSourceId, forceTranscode = false } = {}) {
  const s = getSettings();
  return request(`/Items/${itemId}/PlaybackInfo`, {
    method: 'POST',
    query: { userId: getAuth().userId },
    body: {
      UserId: getAuth().userId,
      DeviceProfile: deviceProfile(),
      StartTimeTicks: startTicks,
      AudioStreamIndex: audioIndex,
      SubtitleStreamIndex: subIndex,
      MediaSourceId: mediaSourceId,
      MaxStreamingBitrate: s.maxBitrate || 200_000_000,
      EnableDirectPlay: !forceTranscode,
      EnableDirectStream: !forceTranscode,
      EnableTranscoding: true,
      AllowVideoStreamCopy: true,
      AllowAudioStreamCopy: true,
      AutoOpenLiveStream: true,
    },
  });
}

const reasonsOf = (url) => {
  const m = /TranscodeReasons=([^&]+)/.exec(url || '');
  return m ? decodeURIComponent(m[1]).split(',') : [];
};

export function resolveSource(itemId, info, mediaSourceId) {
  const src = info.MediaSources.find((m) => m.Id === mediaSourceId) || info.MediaSources[0];
  const { server, token } = getAuth();
  const base = { source: src, playSessionId: info.PlaySessionId, mediaSourceId: src.Id };
  if (src.SupportsDirectPlay || src.SupportsDirectStream) {
    const container = (src.Container || 'mp4').split(',')[0];
    return {
      ...base,
      method: src.SupportsDirectPlay ? 'DirectPlay' : 'DirectStream',
      reasons: [],
      url: buildUrl(`/Videos/${itemId}/stream.${container}`, {
        static: true,
        mediaSourceId: src.Id,
        deviceId: deviceId(),
        api_key: token,
        ApiKey: token,
        PlaySessionId: info.PlaySessionId,
        Tag: src.ETag,
        LiveStreamId: src.LiveStreamId,
      }),
    };
  }
  if (src.TranscodingUrl) {
    const reasons = reasonsOf(src.TranscodingUrl);
    return {
      ...base,
      method: 'Transcode',
      reasons,
      audioOnly: reasons.length > 0 && reasons.every((r) => r.startsWith('Audio') || r === 'ContainerNotSupported'),
      url: server + src.TranscodingUrl,
    };
  }
  throw new Error('No playable source');
}

export async function loadSubtitles(itemId, mediaSourceId, index) {
  const url = buildUrl(`/Videos/${itemId}/${mediaSourceId}/Subtitles/${index}/0/Stream.vtt`);
  const r = await fetch(url, { headers: { Authorization: authHeader() } });
  if (!r.ok) throw new Error(r.status);
  return parseVtt(await r.text());
}

function ts(t) {
  const p = t.trim().split(':');
  let s = 0;
  for (const x of p) s = s * 60 + parseFloat(x.replace(',', '.'));
  return s;
}
function parseVtt(text) {
  const cues = [];
  for (const block of text.replace(/\r/g, '').split(/\n\n+/)) {
    const lines = block.split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    const body = lines
      .slice(i + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ')
      .trim();
    if (body) cues.push({ start: ts(a), end: ts(b.trim().split(/\s+/)[0]), text: body });
  }
  return cues.sort((x, y) => x.start - y.start);
}

/** Trickplay: holds at most one decoded sheet in memory (the TV has little RAM). */
export function trickplay(item, mediaSourceId) {
  const all = item?.Trickplay;
  const tp = all?.[mediaSourceId] || (all && Object.values(all)[0]);
  if (!tp) return null;
  const width = Object.keys(tp)
    .map(Number)
    .sort((a, b) => a - b)[0];
  const info = tp[width];
  let current = { index: -1, url: null, pending: null };
  return {
    ...info,
    async sheet(index) {
      if (current.index === index && current.url) return current.url;
      if (current.pending?.index === index) return current.pending.promise;
      const promise = fetch(buildUrl(`/Videos/${item.Id}/Trickplay/${width}/${index}.jpg`, { mediaSourceId }), {
        headers: { Authorization: authHeader() },
      })
        .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
        .then((b) => {
          if (current.url) URL.revokeObjectURL(current.url);
          current = { index, url: URL.createObjectURL(b), pending: null };
          return current.url;
        });
      current.pending = { index, promise };
      return promise;
    },
    release() {
      if (current.url) URL.revokeObjectURL(current.url);
      current = { index: -1, url: null, pending: null };
    },
  };
}

export const reportStart = (b) => request('/Sessions/Playing', { method: 'POST', body: b }).catch(() => {});
export const reportProgress = (b) => request('/Sessions/Playing/Progress', { method: 'POST', body: b }).catch(() => {});
// The latest "stopped" report. Screens wait on it before reloading watch state, so
// Continue Watching / Next Up reflect what was just watched.
let lastStop = Promise.resolve();
export const reportStopped = (b) => (lastStop = request('/Sessions/Playing/Stopped', { method: 'POST', body: b }).catch(() => {}));
export const afterPlaybackSaved = () =>
  Promise.race([lastStop, new Promise((r) => setTimeout(r, 4000))]).then(() => new Promise((r) => setTimeout(r, 250)));
export const stopEncoding = (playSessionId) =>
  request('/Videos/ActiveEncodings', { method: 'DELETE', query: { deviceId: deviceId(), playSessionId } }).catch(() => {});
