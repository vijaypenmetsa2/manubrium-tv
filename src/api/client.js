// Minimal Jellyfin REST client for the TV (Jellyfin 10.9+ routes).
export const CLIENT = { name: 'Manubrium TV', version: '0.1.0' };
/* global __DEFAULT_SERVER__ */
// Pre-filled on the sign-in screen. Set it in the git-ignored .local-config.json
// ({ "defaultServer": "https://jellyfin.example.com" }); empty when that file is absent.
export const DEFAULT_SERVER = typeof __DEFAULT_SERVER__ === 'string' ? __DEFAULT_SERVER__ : '';

// ---------- accounts ----------
// Several accounts can be signed in at once (same or different servers). Each one has its
// own Jellyfin DeviceId, so the server treats them as separate devices and signing one in
// never revokes another's session.
const LEGACY_AUTH_KEY = 'mtv.auth';
const ACCOUNTS_KEY = 'mtv.accounts';
const ACTIVE_KEY = 'mtv.active';
const DEVICE_KEY = 'mtv.deviceId';

const newDeviceId = () => 'mtv' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
function baseDeviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = newDeviceId();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}
const keyOf = (a) => a.server + '|' + a.userId;

let accounts = [];
try {
  accounts = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '[]');
  const legacy = JSON.parse(localStorage.getItem(LEGACY_AUTH_KEY) || 'null');
  if (legacy && !accounts.length) accounts = [{ ...legacy, deviceId: baseDeviceId(), key: keyOf(legacy) }];
} catch {
  accounts = [];
}
let auth = accounts.find((a) => a.key === localStorage.getItem(ACTIVE_KEY)) || accounts[0] || null;

const listeners = new Set();
function persist() {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  if (auth) localStorage.setItem(ACTIVE_KEY, auth.key);
  else localStorage.removeItem(ACTIVE_KEY);
  localStorage.removeItem(LEGACY_AUTH_KEY);
}
const emit = () => listeners.forEach((l) => l(auth));
persist();

export const getAuth = () => auth;
export const getAccounts = () => accounts;
export function onAuthChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
/** Adds (or refreshes) an account and makes it the active one. */
export function setAuth(next) {
  if (!next) {
    auth = null;
  } else {
    next = { ...next, key: keyOf(next) };
    const i = accounts.findIndex((a) => a.key === next.key);
    accounts = i >= 0 ? accounts.map((a, j) => (j === i ? { ...a, ...next } : a)) : [...accounts, next];
    auth = accounts.find((a) => a.key === next.key);
  }
  persist();
  emit();
}
export function switchAccount(key) {
  const a = accounts.find((x) => x.key === key);
  if (!a || a.key === auth?.key) return;
  auth = a;
  persist();
  emit();
}
/** Updates fields of the active account without switching (e.g. a new avatar tag). */
export function updateActive(patch) {
  if (!auth) return;
  accounts = accounts.map((a) => (a.key === auth.key ? { ...a, ...patch } : a));
  auth = accounts.find((a) => a.key === auth.key);
  persist();
}
function dropAccount(key) {
  accounts = accounts.filter((a) => a.key !== key);
  if (auth?.key === key) auth = accounts[0] || null;
  persist();
  emit();
}
/** Signs one account out on its server (revoking its token) and forgets it on this TV. */
export async function removeAccount(key) {
  const a = accounts.find((x) => x.key === key);
  if (a) await request('/Sessions/Logout', { method: 'POST', server: a.server, token: a.token, device: a.deviceId }).catch(() => {});
  dropAccount(key);
}

// DeviceId used while signing a new account in; it becomes that account's permanent id.
let pendingDevice = null;
export function beginLogin() {
  pendingDevice = accounts.length ? newDeviceId() : baseDeviceId();
}
export const deviceId = () => auth?.deviceId || baseDeviceId();

export function normalizeServer(input) {
  let url = String(input || '').trim();
  // default to HTTPS so a typed address never sends a password unencrypted
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  return url.replace(/\/+$/, '');
}

export function authHeader(token = auth?.token, device = deviceId()) {
  let h = `MediaBrowser Client="${CLIENT.name}", Device="LG webOS TV", DeviceId="${device}", Version="${CLIENT.version}"`;
  if (token) h += `, Token="${token}"`;
  return h;
}

export function buildUrl(path, query, server = auth?.server) {
  let url = server + path;
  if (query) {
    const parts = [];
    for (const k in query) {
      const v = query[k];
      if (v === undefined || v === null || v === '') continue;
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(Array.isArray(v) ? v.join(',') : v));
    }
    if (parts.length) url += '?' + parts.join('&');
  }
  return url;
}

export async function request(path, { method = 'GET', query, body, server, token, signal, device } = {}) {
  // requests to a specific server without a token are sign-in steps: use the new account's device id
  const dev = device || (server && !token ? pendingDevice || deviceId() : deviceId());
  const res = await fetch(buildUrl(path, query, server ?? auth?.server), {
    method,
    signal,
    headers: { Authorization: authHeader(token ?? (server ? undefined : auth?.token), dev), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && auth && !server) {
    // this account's session was revoked: forget only this one, keep the others
    dropAccount(auth.key);
    throw new Error('Session expired');
  }
  if (!res.ok) throw new Error(`${res.status}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

const uid = () => auth?.userId;
const FIELDS = 'Overview,Genres,ProductionYear,OfficialRating,CommunityRating,RunTimeTicks,ChildCount,Taglines';
const IMG = 'Primary,Backdrop,Thumb,Logo';

// ---------- auth ----------
export const getPublicInfo = (server) => request('/System/Info/Public', { server });
export const getPublicUsers = (server) => request('/Users/Public', { server }).catch(() => []);

function saveLogin(server, res, info) {
  setAuth({
    server,
    serverName: info?.ServerName || server,
    token: res.AccessToken,
    userId: res.User.Id,
    userName: res.User.Name,
    imageTag: res.User.PrimaryImageTag || null,
    deviceId: pendingDevice || baseDeviceId(),
  });
  pendingDevice = null;
}

export function avatarUrl(a, size = 240) {
  return a?.imageTag ? buildUrl(`/Users/${a.userId}/Images/Primary`, { tag: a.imageTag, width: size, quality: 90 }, a.server) : null;
}

export async function login(server, username, password) {
  const res = await request('/Users/AuthenticateByName', { method: 'POST', server, body: { Username: username, Pw: password } });
  saveLogin(server, res, await getPublicInfo(server).catch(() => null));
}

export const quickConnectInitiate = (server) => request('/QuickConnect/Initiate', { method: 'POST', server });
export const quickConnectState = (server, secret) => request('/QuickConnect/Connect', { server, query: { secret } });
export async function quickConnectFinish(server, secret) {
  const res = await request('/Users/AuthenticateWithQuickConnect', { method: 'POST', server, body: { Secret: secret } });
  saveLogin(server, res, await getPublicInfo(server).catch(() => null));
}

/** Signs the current account out; the app switches to another signed-in account if there is one. */
export async function logout() {
  if (auth) await removeAccount(auth.key);
}

// ---------- browsing ----------
export const getViews = () => request('/UserViews', { query: { userId: uid() } });
export const getResume = () =>
  request('/UserItems/Resume', { query: { userId: uid(), limit: 20, mediaTypes: 'Video', fields: FIELDS, enableImageTypes: IMG } });
export const getNextUp = () =>
  request('/Shows/NextUp', { query: { userId: uid(), limit: 20, fields: FIELDS, enableImageTypes: IMG, enableResumable: false, enableRewatching: false } });
export const getLatest = (parentId) =>
  request('/Items/Latest', { query: { userId: uid(), parentId, limit: 24, fields: FIELDS, enableImageTypes: IMG } });
export const getItems = (query) => request('/Items', { query: { userId: uid(), fields: FIELDS, enableImageTypes: IMG, ...query } });
export const getItem = (id) => request(`/Items/${id}`, { query: { userId: uid() } });
export const getSeasons = (seriesId) => request(`/Shows/${seriesId}/Seasons`, { query: { userId: uid() } });
export const getEpisodes = (seriesId, seasonId) =>
  request(`/Shows/${seriesId}/Episodes`, { query: { userId: uid(), seasonId, fields: 'Overview,RunTimeTicks', enableImageTypes: 'Primary,Thumb' } });
export const getSeriesNextUp = (seriesId) =>
  request('/Shows/NextUp', { query: { userId: uid(), seriesId, limit: 1, enableRewatching: true } }).then((r) => r.Items?.[0] || null);
export async function getNextEpisode(item) {
  if (item?.Type !== 'Episode' || !item.SeriesId) return null;
  const r = await request(`/Shows/${item.SeriesId}/Episodes`, { query: { userId: uid(), startItemId: item.Id, limit: 2 } });
  return r.Items?.[1] || null;
}
export const getMediaSegments = (id) => request(`/MediaSegments/${id}`).then((r) => r?.Items || []).catch(() => []);
export const setPlayed = (id, on) => request(`/UserPlayedItems/${id}`, { method: on ? 'POST' : 'DELETE', query: { userId: uid() } });
export const setFavorite = (id, on) => request(`/UserFavoriteItems/${id}`, { method: on ? 'POST' : 'DELETE', query: { userId: uid() } });

// ---------- images (always sized exactly for where they're shown) ----------
function source(i, type) {
  const t = i.ImageTags || {};
  switch (type) {
    case 'Primary':
      if ((i.Type === 'Episode' || i.Type === 'Season') && i.SeriesPrimaryImageTag && i._seriesPoster)
        return [i.SeriesId, i.SeriesPrimaryImageTag];
      if (t.Primary) return [i.Id, t.Primary];
      if (i.SeriesPrimaryImageTag) return [i.SeriesId, i.SeriesPrimaryImageTag];
      return null;
    case 'SeriesPrimary':
      if (i.SeriesPrimaryImageTag) return [i.SeriesId, i.SeriesPrimaryImageTag, 'Primary'];
      return t.Primary ? [i.Id, t.Primary, 'Primary'] : null;
    case 'Backdrop':
      if (i.BackdropImageTags?.length) return [i.Id, i.BackdropImageTags[0]];
      if (i.ParentBackdropImageTags?.length) return [i.ParentBackdropItemId, i.ParentBackdropImageTags[0]];
      return null;
    case 'Logo':
      if (t.Logo) return [i.Id, t.Logo];
      if (i.ParentLogoImageTag) return [i.ParentLogoItemId, i.ParentLogoImageTag];
      return null;
    case 'Thumb':
      if (t.Thumb) return [i.Id, t.Thumb];
      if (i.ParentThumbImageTag) return [i.ParentThumbItemId, i.ParentThumbImageTag];
      return null;
  }
  return null;
}

export function img(item, type, width, quality = 82) {
  if (!item) return null;
  const s = source(item, type);
  if (!s) return null;
  const [id, tag, realType] = s;
  return buildUrl(`/Items/${id}/Images/${realType || type}`, { tag, fillWidth: width, quality });
}
