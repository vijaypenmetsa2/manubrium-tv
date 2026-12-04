const KEY = 'mtv.settings';
// audio/subtitle language: ISO 639-2 codes ('' = whatever the file marks as default)
const DEFAULTS = { maxBitrate: 0, subtitleSize: 100, autoplayNext: true, autoSkipIntro: false, audioLang: 'eng', subLang: 'eng', subMode: 'always', autoRenewDevMode: true };
let state = { ...DEFAULTS };
try {
  state = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
} catch {
  /* ignore */
}
export const getSettings = () => state;
export function updateSettings(patch) {
  state = { ...state, ...patch };
  localStorage.setItem(KEY, JSON.stringify(state));
}
