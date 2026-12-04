import { useEffect, useRef, useState } from 'preact/hooks';
import { getAuth, onAuthChange, getViews, request, updateActive } from './api/client.js';
import { AccountSwitcher } from './components/Accounts.jsx';
import { useStack, back, reset } from './lib/nav.js';
import { useKeys } from './lib/keys.js';
import { Login } from './screens/Login.jsx';
import { Home } from './screens/Home.jsx';
import { Library } from './screens/Library.jsx';
import { Details } from './screens/Details.jsx';
import { Player } from './screens/Player.jsx';
import { Settings } from './screens/Settings.jsx';

function Exit({ active, onStay }) {
  const [f, setF] = useState(0);
  useKeys((k) => {
    if (k === 'left' || k === 'right') setF((x) => 1 - x);
    else if (k === 'enter') f === 0 ? onStay() : window.close();
    else if (k === 'back') onStay();
  }, active);
  return (
    <div class="exit">
      <div class="exit-card">
        <h2>Exit Manubrium?</h2>
        <div class="exit-btns">
          <div class={`btn ${f === 0 ? 'focused' : ''}`}>Stay</div>
          <div class={`btn primary ${f === 1 ? 'focused' : ''}`}>Exit</div>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const [auth, setAuthState] = useState(getAuth());
  const [views, setViews] = useState([]);
  const [exitAsk, setExitAsk] = useState(false);
  const [switcher, setSwitcher] = useState(false);
  const [adding, setAdding] = useState(false);
  const stack = useStack();

  const activeKey = useRef(auth?.key);
  useEffect(
    () =>
      onAuthChange((a) => {
        setAdding(false);
        // only reset navigation when the active account actually changed
        if (activeKey.current !== a?.key) {
          activeKey.current = a?.key;
          setViews([]);
          reset('home');
        }
        setAuthState(a);
      }),
    [],
  );
  useEffect(() => {
    if (!auth) return;
    getViews().then((r) => setViews(r.Items || [])).catch(() => {});
    // keep the avatar in sync with the server profile picture
    request('/Users/Me')
      .then((u) => u && u.PrimaryImageTag !== auth.imageTag && updateActive({ imageTag: u.PrimaryImageTag || null }))
      .catch(() => {});
  }, [auth?.key]);
  useEffect(() => {
    const open = () => setSwitcher(true);
    window.addEventListener('mtv:switch-account', open);
    return () => window.removeEventListener('mtv:switch-account', open);
  }, []);

  const inPlayer = stack[stack.length - 1]?.name === 'player';
  const overlay = exitAsk || switcher || adding;

  // Back on Home asks before closing the app; the blue button opens the account switcher
  useKeys((k) => {
    if (k === 'back' && stack.length === 1 && auth && !adding && !switcher) setExitAsk(true);
    else if (k === 'blue' && auth && !inPlayer && !adding) setSwitcher(true);
    else return false;
  }, true);

  if (!auth) return <Login active />;
  if (adding) return <Login active onCancel={() => setAdding(false)} />;

  return (
    <div class="app" key={auth.key}>
      {stack.map((s, i) => {
        const top = i === stack.length - 1;
        const props = { ...s.params, active: top && !overlay, views };
        let el;
        switch (s.name) {
          case 'library': el = <Library {...props} />; break;
          case 'details': el = <Details {...props} />; break;
          case 'player': el = <Player {...props} />; break;
          case 'settings': el = <Settings {...props} />; break;
          default: el = <Home {...props} />;
        }
        // keep screens below mounted (instant Back) but out of the render tree's paint
        return (
          <div key={s.key} class={`layer ${top ? 'top' : 'hidden'}`}>
            {el}
          </div>
        );
      })}
      {exitAsk && <Exit active onStay={() => setExitAsk(false)} />}
      {switcher && (
        <AccountSwitcher
          active
          onClose={() => setSwitcher(false)}
          onAdd={() => {
            setSwitcher(false);
            setAdding(true);
          }}
        />
      )}
    </div>
  );
}
