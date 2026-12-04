import { useEffect, useState } from 'preact/hooks';
import { getAuth, logout, CLIENT } from '../api/client.js';
import { capabilities } from '../api/profile.js';
import { getSettings, updateSettings } from '../lib/settings.js';
import { LANGS, SUB_MODES, langName } from '../lib/lang.js';
import { useKeys, clamp } from '../lib/keys.js';
import { back, reset } from '../lib/nav.js';
import { Mark } from '../components/ui.jsx';
import { devModeAvailable, getDevModeState, onDevModeChange, checkDevMode, renewDevMode, autoRenew } from '../lib/devmode.js';

function devModeStatus(d) {
  if (d.error) return d.error;
  const parts = [];
  if (d.hoursLeft != null) {
    const days = Math.floor(d.hoursLeft / 24);
    parts.push(days >= 1 ? `${days} days left` : `${Math.floor(d.hoursLeft)} h left`);
  }
  if (d.lastRenew) {
    const h = (Date.now() - d.lastRenew) / 3600000;
    parts.push(h < 1 ? 'renewed just now' : h < 24 ? `renewed ${Math.floor(h)} h ago` : `renewed ${Math.floor(h / 24)} days ago`);
  }
  return parts.join(' · ') || 'Checking…';
}

const BITRATES = [
  [0, 'Maximum (prefer Direct Play)'],
  [80_000_000, '80 Mbps'],
  [40_000_000, '40 Mbps'],
  [20_000_000, '20 Mbps'],
  [10_000_000, '10 Mbps'],
  [4_000_000, '4 Mbps'],
];
const SUB_SIZES = [70, 85, 100, 120, 140, 170];

export function Settings({ active }) {
  const [s, setS] = useState(getSettings());
  const [focus, setFocus] = useState(0);
  const set = (p) => {
    updateSettings(p);
    setS(getSettings());
  };
  const [dev, setDev] = useState(getDevModeState());
  const [renewing, setRenewing] = useState(false);
  useEffect(() => {
    if (!devModeAvailable()) return;
    checkDevMode();
    return onDevModeChange(setDev);
  }, []);
  const cycle = (list, value, dir) => list[clamp(list.indexOf(value) + dir, 0, list.length - 1)];
  const bIdx = Math.max(0, BITRATES.findIndex((b) => b[0] === s.maxBitrate));

  const langCodes = LANGS.map((l) => l.code);
  const modeIds = SUB_MODES.map((m) => m.id);
  const rows = [
    { label: 'Audio language', value: langName(s.audioLang), adjust: (d) => set({ audioLang: cycle(langCodes, s.audioLang, d) }) },
    { label: 'Subtitle language', value: langName(s.subLang), adjust: (d) => set({ subLang: cycle(langCodes, s.subLang, d) }) },
    { label: 'Subtitles', value: SUB_MODES.find((m) => m.id === s.subMode)?.name || 'Always on', adjust: (d) => set({ subMode: cycle(modeIds, s.subMode, d) }) },
    ...(devModeAvailable()
      ? [
          {
            label: 'Auto-renew Developer Mode',
            value: s.autoRenewDevMode ? 'On' : 'Off',
            adjust: () => {
              set({ autoRenewDevMode: !s.autoRenewDevMode });
              if (!s.autoRenewDevMode) autoRenew();
            },
          },
          {
            label: 'Developer Mode',
            info: renewing ? 'Renewing…' : devModeStatus(dev),
            action: async () => {
              setRenewing(true);
              await renewDevMode();
              setRenewing(false);
            },
            plain: true,
          },
        ]
      : []),
    { label: 'Streaming quality', value: BITRATES[bIdx][1], adjust: (d) => set({ maxBitrate: BITRATES[clamp(bIdx + d, 0, BITRATES.length - 1)][0] }) },
    { label: 'Subtitle size', value: `${s.subtitleSize}%`, adjust: (d) => set({ subtitleSize: cycle(SUB_SIZES, s.subtitleSize, d) }) },
    { label: 'Autoplay next episode', value: s.autoplayNext ? 'On' : 'Off', adjust: () => set({ autoplayNext: !s.autoplayNext }) },
    { label: 'Skip intros automatically', value: s.autoSkipIntro ? 'On' : 'Off', adjust: () => set({ autoSkipIntro: !s.autoSkipIntro }) },
    { label: 'Switch account', action: () => window.dispatchEvent(new Event('mtv:switch-account')), plain: true },
    {
      label: `Sign out of ${getAuth()?.userName || 'this account'}`,
      action: async () => {
        await logout();
        reset('home');
      },
    },
  ];

  useKeys((k) => {
    const r = rows[focus];
    if (k === 'up') setFocus(clamp(focus - 1, 0, rows.length - 1));
    else if (k === 'down') setFocus(clamp(focus + 1, 0, rows.length - 1));
    else if (k === 'left' && r.adjust) r.adjust(-1);
    else if ((k === 'right' || k === 'enter') && r.adjust) r.adjust(1);
    else if (k === 'enter' && r.action) r.action();
    else if (k === 'back') back();
    else return false;
  }, active);

  const c = capabilities();
  const a = getAuth();
  return (
    <div class="screen settings">
      <div class="settings-head">
        <Mark size={56} />
        <h1>Settings</h1>
      </div>
      <div class="settings-viewport">
      <div class="settings-list" style={`transform:translate3d(0,${-Math.max(0, focus - 6) * 82}px,0)`}>
        {rows.map((r, i) => (
          <div key={r.label} class={`setting ${focus === i ? 'focused' : ''} ${r.action && !r.plain ? 'danger' : ''}`}>
            <span>{r.label}</span>
            {r.value && <span class="setting-value">‹ {r.value} ›</span>}
            {r.info && <span class="setting-info">{r.info}{focus === i ? "  ·  OK to renew now" : ""}</span>}
          </div>
        ))}
      </div>
      </div>
      <div class="settings-foot dim">
        <div>
          {a?.userName} on {a?.serverName} · {CLIENT.name} {CLIENT.version}
        </div>
        <div class="caps">
          Direct play:{' '}
          {Object.entries(c)
            .filter(([, v]) => v)
            .map(([k]) => k.toUpperCase())
            .join(' · ')}
        </div>
      </div>
    </div>
  );
}
