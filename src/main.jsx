import { render } from 'preact';
import { App } from './App.jsx';
import { startAutoRenew } from './lib/devmode.js';
import './styles.css';

// The UI is drawn on a fixed 1920×1080 canvas. On the TV that's exactly the screen;
// in a desktop browser (for testing) it's scaled to fit.
function fit() {
  const s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
  document.getElementById('root').style.transform = s === 1 ? '' : `scale(${s})`;
}
window.addEventListener('resize', fit);
fit();

// Magic Remote pointer: show the cursor only while it's in use
document.addEventListener('cursorStateChange', (e) => {
  document.body.style.cursor = e.detail && e.detail.visibility ? 'default' : 'none';
});

render(<App />, document.getElementById('root'));

// keep LG Developer Mode alive (if enabled in Settings) so the TV never removes the app
startAutoRenew();
