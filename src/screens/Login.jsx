import { useEffect, useRef, useState } from 'preact/hooks';
import {
  DEFAULT_SERVER, getPublicInfo, getPublicUsers, login, normalizeServer,
  quickConnectInitiate, quickConnectState, quickConnectFinish, beginLogin, getAuth,
} from '../api/client.js';
import { Mark } from '../components/ui.jsx';
import { useKeys, clamp } from '../lib/keys.js';

const LAST = 'mtv.lastServer';

/** Text field that opens the TV keyboard on OK and hands focus back to the remote on Up/Down. */
function Field({ value, onInput, focused, placeholder, type = 'text', onSubmit, editing, setEditing }) {
  const ref = useRef(null);
  useEffect(() => {
    if (editing && focused) ref.current?.focus();
    else ref.current?.blur();
  }, [editing, focused]);
  return (
    <input
      ref={ref}
      class={`field ${focused ? 'focused' : ''}`}
      type={type}
      value={value}
      placeholder={placeholder}
      onInput={(e) => onInput(e.currentTarget.value)}
      onBlur={() => setEditing(false)}
      onKeyDown={(e) => {
        if (e.keyCode === 13) {
          e.preventDefault();
          setEditing(false);
          onSubmit?.();
        }
      }}
    />
  );
}

export function Login({ active, onCancel }) {
  // a fresh Jellyfin device id for this sign-in (becomes the new account's id)
  useState(() => beginLogin());
  const [step, setStep] = useState('server');
  const [server, setServer] = useState(localStorage.getItem(LAST) || DEFAULT_SERVER);
  const [info, setInfo] = useState(null);
  const [users, setUsers] = useState([]);
  const [qc, setQc] = useState(null); // { code, secret } | { error }
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [focus, setFocus] = useState(onCancel ? 1 : 0); // adding an account: Connect is focused
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function connect() {
    setBusy(true);
    setError('');
    try {
      const url = normalizeServer(server);
      const i = await getPublicInfo(url);
      localStorage.setItem(LAST, url);
      setInfo({ ...i, url });
      setUsers(await getPublicUsers(url));
      setStep('quick');
      setFocus(0);
    } catch {
      setError('Could not reach that server.');
    }
    setBusy(false);
  }

  // Quick Connect: show a code, poll until it's approved on another device
  useEffect(() => {
    if (step !== 'quick' || !info) return;
    let alive = true;
    let timer;
    setQc(null);
    quickConnectInitiate(info.url)
      .then((r) => {
        if (!alive) return;
        setQc({ code: r.Code, secret: r.Secret });
        const poll = async () => {
          try {
            const s = await quickConnectState(info.url, r.Secret);
            if (!alive) return;
            if (s.Authenticated) return quickConnectFinish(info.url, r.Secret);
          } catch {
            /* keep polling */
          }
          timer = setTimeout(poll, 2500);
        };
        timer = setTimeout(poll, 2500);
      })
      .catch(() => alive && setQc({ error: true }));
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [step, info]);

  async function signIn() {
    setBusy(true);
    setError('');
    try {
      await login(info.url, user, pass);
    } catch {
      setError('Wrong username or password.');
      setBusy(false);
    }
  }

  // focus targets per step
  const targets =
    step === 'server'
      ? ['server', 'connect']
      : step === 'quick'
        ? ['password', 'change']
        : [...users.map((u) => 'user:' + u.Name), 'username', 'password-field', 'signin', 'back'];
  const f = clamp(focus, 0, targets.length - 1);
  const cur = targets[f];

  useKeys((k) => {
    if (editing) {
      // Back while typing just closes the keyboard (never falls through to the app)
      if (k === 'back') {
        setEditing(false);
        return;
      }
      return false;
    }
    if (k === 'up' || k === 'left') setFocus(clamp(f - 1, 0, targets.length - 1));
    else if (k === 'down' || k === 'right') setFocus(clamp(f + 1, 0, targets.length - 1));
    else if (k === 'back') {
      if (step === 'password') setStep('quick');
      else if (step === 'quick') setStep('server');
      else if (onCancel) return onCancel();
      else return false;
      setFocus(0);
    } else if (k === 'enter') {
      if (cur === 'server' || cur === 'username' || cur === 'password-field') setEditing(true);
      else if (cur === 'connect') connect();
      else if (cur === 'password') {
        setStep('password');
        setFocus(users.length ? 0 : 0);
      } else if (cur === 'change') {
        setStep('server');
        setFocus(0);
      } else if (cur.startsWith('user:')) {
        setUser(cur.slice(5));
        setFocus(targets.indexOf('password-field'));
        setEditing(true);
      } else if (cur === 'signin') signIn();
      else if (cur === 'back') {
        setStep('quick');
        setFocus(0);
      }
    } else return false;
  }, active);

  return (
    <div class="screen login">
      <div class="login-glow" />
      <div class="login-card">
        <div class="login-brand">
          <Mark size={72} />
          <h1>Manubrium</h1>
        </div>

        {step === 'server' && (
          <div class="login-body">
            <p class="dim">{onCancel ? "Add an account · Jellyfin server (Back to cancel)" : "Jellyfin server"}</p>
            <Field value={server} onInput={setServer} placeholder="https://jellyfin.example.com" focused={cur === 'server'} editing={editing} setEditing={setEditing} onSubmit={() => setFocus(1)} />
            <div class={`btn primary wide ${cur === 'connect' ? 'focused' : ''}`}>{busy ? 'Connecting…' : 'Connect'}</div>
          </div>
        )}

        {step === 'quick' && (
          <div class="login-body">
            <p class="dim">
              Signing in to <b>{info?.ServerName}</b>
            </p>
            {qc?.code ? (
              <>
                <div class="qc-code">{qc.code}</div>
                <p class="qc-help">
                  On your phone or computer, open Jellyfin → your profile → <b>Quick Connect</b>, and enter this code.
                </p>
              </>
            ) : qc?.error ? (
              <p class="qc-help">Quick Connect is turned off on this server. Sign in with a password instead.</p>
            ) : (
              <p class="qc-help">Getting a code…</p>
            )}
            <div class={`btn wide ${cur === 'password' ? 'focused' : ''}`}>Sign in with password</div>
            <div class={`btn ghost wide ${cur === 'change' ? 'focused' : ''}`}>Change server</div>
          </div>
        )}

        {step === 'password' && (
          <div class="login-body">
            {users.length > 0 && (
              <div class="users">
                {users.map((u) => (
                  <div key={u.Id} class={`user ${cur === 'user:' + u.Name ? 'focused' : ''} ${user === u.Name ? 'current' : ''}`}>
                    <span class="user-avatar">{u.Name[0].toUpperCase()}</span>
                    {u.Name}
                  </div>
                ))}
              </div>
            )}
            <Field value={user} onInput={setUser} placeholder="Username" focused={cur === 'username'} editing={editing} setEditing={setEditing} onSubmit={() => setFocus(targets.indexOf('password-field'))} />
            <Field value={pass} onInput={setPass} placeholder="Password" type="password" focused={cur === 'password-field'} editing={editing} setEditing={setEditing} onSubmit={() => setFocus(targets.indexOf('signin'))} />
            <div class={`btn primary wide ${cur === 'signin' ? 'focused' : ''}`}>{busy ? 'Signing in…' : 'Sign in'}</div>
            <div class={`btn ghost wide ${cur === 'back' ? 'focused' : ''}`}>Back</div>
          </div>
        )}
        {error && <div class="error">{error}</div>}
      </div>
    </div>
  );
}
