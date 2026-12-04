// Keeps LG Developer Mode alive from the TV itself.
//
// Developer Mode expires ~1000 h after it was last extended, and the TV then deletes
// sideloaded apps (this one included). LG's "Extend" button just calls LG's server with
// the TV's Developer Mode session token; this does the same, automatically, whenever the
// app is opened (at most every 12 h) and every 6 h while it stays open.
// The token is baked in at build time from .devmode-token (never stored in source).
import { getSettings } from './settings.js';

/* global __DEVMODE_TOKEN__ */
const TOKEN = typeof __DEVMODE_TOKEN__ === 'string' ? __DEVMODE_TOKEN__ : '';
const BASE = 'https://developer.lge.com/secure/';
const STATE_KEY = 'mtv.devmode';
const RENEW_EVERY = 12 * 3600 * 1000;

export const devModeAvailable = () => !!TOKEN;

function loadState() {
  try {
    return JSON.parse(localStorage.getItem(STATE_KEY) || '{}');
  } catch {
    return {};
  }
}
let state = loadState(); // { lastRenew, hoursLeft, checkedAt, error }
const subs = new Set();
const save = (patch) => {
  state = { ...state, ...patch };
  localStorage.setItem(STATE_KEY, JSON.stringify(state));
  subs.forEach((f) => f(state));
};
export const getDevModeState = () => state;
export function onDevModeChange(f) {
  subs.add(f);
  return () => subs.delete(f);
}

async function call(path) {
  const r = await fetch(`${BASE}${path}?sessionToken=${encodeURIComponent(TOKEN)}`, { cache: 'no-store' });
  const j = await r.json();
  if (j.result !== 'success') throw new Error(j.errorMsg || 'LG refused the request');
  return j;
}
// "999:59:36" -> hours as a number
const toHours = (s) => {
  const m = /^(\d+):(\d+)/.exec(s || '');
  return m ? Number(m[1]) + Number(m[2]) / 60 : null;
};

/** Asks LG how long Developer Mode has left. */
export async function checkDevMode() {
  if (!TOKEN) return state;
  try {
    const j = await call('CheckDevModeSession.dev');
    save({ hoursLeft: toHours(j.errorMsg), checkedAt: Date.now(), error: null });
  } catch (e) {
    save({ checkedAt: Date.now(), error: describe(e) });
  }
  return state;
}

/** Extends Developer Mode back to the full ~1000 h (same as pressing Extend). */
export async function renewDevMode() {
  if (!TOKEN) return state;
  try {
    await call('ResetDevModeSession.dev');
    save({ lastRenew: Date.now(), error: null });
  } catch (e) {
    save({ error: describe(e) });
  }
  return checkDevMode();
}

function describe(e) {
  const m = String(e?.message || e);
  if (/token|session|invalid|expired/i.test(m)) return 'Developer Mode token is no longer valid. Reinstall Manubrium from the PC.';
  if (/fetch|network|Failed/i.test(m)) return "Couldn't reach LG's server.";
  return m;
}

/** Renews if auto-renew is on and the last renewal is old enough. Safe to call often. */
export async function autoRenew() {
  if (!TOKEN || !getSettings().autoRenewDevMode) return;
  if (state.lastRenew && Date.now() - state.lastRenew < RENEW_EVERY) return;
  await renewDevMode();
}

let timer = null;
/** Starts the background schedule: once now, then every 6 h while the app is open. */
export function startAutoRenew() {
  if (!TOKEN || timer) return;
  autoRenew();
  timer = setInterval(autoRenew, 6 * 3600 * 1000);
}
