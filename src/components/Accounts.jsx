import { useState } from 'preact/hooks';
import { getAccounts, getAuth, switchAccount, removeAccount, avatarUrl } from '../api/client.js';
import { useKeys, clamp } from '../lib/keys.js';
import { Mark } from './ui.jsx';

export function Avatar({ account, size = 200 }) {
  const url = avatarUrl(account, size * 2);
  const [failed, setFailed] = useState(false);
  return (
    <div class="avatar" style={`width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px`}>
      {url && !failed ? <img src={url} alt="" onError={() => setFailed(true)} /> : (account?.userName || '?')[0].toUpperCase()}
    </div>
  );
}

/** "Who's watching?" — switch, add, or sign out of accounts. */
export function AccountSwitcher({ active, onClose, onAdd }) {
  const accounts = getAccounts();
  const current = getAuth();
  const tiles = [...accounts, { add: true, key: '__add' }];
  const [focus, setFocus] = useState(Math.max(0, accounts.findIndex((a) => a.key === current?.key)));
  const [onRemove, setOnRemove] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const f = clamp(focus, 0, tiles.length - 1);
  const t = tiles[f];

  useKeys((k) => {
    if (k === 'back') {
      if (onRemove) {
        setOnRemove(false);
        setConfirm(false);
      } else if (current) onClose();
      return;
    }
    if (onRemove) {
      if (k === 'up') {
        setOnRemove(false);
        setConfirm(false);
      } else if (k === 'enter') {
        if (!confirm) return setConfirm(true);
        const wasCurrent = t.key === current?.key;
        removeAccount(t.key).then(() => {
          setOnRemove(false);
          setConfirm(false);
          setFocus(0);
          if (wasCurrent || !getAccounts().length) onClose();
        });
      }
      return;
    }
    if (k === 'left') setFocus(clamp(f - 1, 0, tiles.length - 1));
    else if (k === 'right') setFocus(clamp(f + 1, 0, tiles.length - 1));
    else if (k === 'down' && !t.add) setOnRemove(true);
    else if (k === 'enter') {
      if (t.add) onAdd();
      else {
        switchAccount(t.key);
        onClose();
      }
    }
  }, active);

  return (
    <div class="switcher">
      <div class="switcher-brand">
        <Mark size={52} />
        <span>Manubrium</span>
      </div>
      <h1>Who's watching?</h1>
      <div class="profiles">
        {tiles.map((a, i) => (
          <div key={a.key} class={`profile ${i === f && !onRemove ? 'focused' : ''} ${i === f ? 'selected' : ''}`}>
            {a.add ? (
              <div class="avatar add" style="width:200px;height:200px">+</div>
            ) : (
              <Avatar account={a} />
            )}
            <div class="profile-name">{a.add ? 'Add account' : a.userName}</div>
            {!a.add && <div class="profile-server">{a.serverName}</div>}
            {!a.add && a.key === current?.key && <div class="profile-now">Watching now</div>}
          </div>
        ))}
      </div>
      <div class="switcher-foot">
        {!t.add && (
          <div class={`btn ghost danger ${onRemove ? 'focused' : ''}`}>
            {onRemove && confirm ? `Press OK again to sign out of ${t.userName}` : `Sign out of ${t.userName}`}
          </div>
        )}
        <div class="dim small hint">{onRemove ? '▲ Back to profiles' : '◀ ▶ Choose   OK Switch   ▼ Sign out   Back Close'}</div>
      </div>
    </div>
  );
}
