// Remote-control key handling. Screens register a handler; only the top one receives keys.
import { useEffect, useRef } from 'preact/hooks';

const MAP = {
  37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'enter',
  461: 'back', 8: 'back', 27: 'back', // 461 = webOS Back; Backspace/Esc for testing on a PC
  415: 'play', 19: 'pause', 413: 'stop', 417: 'ff', 412: 'rw', 179: 'playpause',
  403: 'red', 404: 'green', 405: 'yellow', 406: 'blue', 33: 'pageup', 34: 'pagedown',
};

const stack = [];
if (import.meta.env.DEV) window.__keyStack = stack; // debug aid (dev server only)
let installed = false;

function install() {
  if (installed) return;
  installed = true;
  window.addEventListener(
    'keydown',
    (e) => {
      const key = MAP[e.keyCode];
      if (!key) return;
      // let text inputs keep left/right/backspace for editing
      const t = e.target;
      if (t && t.tagName === 'INPUT' && (key === 'left' || key === 'right' || (key === 'back' && e.keyCode === 8))) return;
      // newest handler first; a handler returns false to pass the key down
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].current(key, e) !== false) {
          e.preventDefault();
          return;
        }
      }
    },
    true,
  );
}

/** Registers `handler(key, event)` while `active` is true. Return false to let the key through. */
export function useKeys(handler, active = true) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return;
    install();
    stack.push(ref);
    return () => {
      const i = stack.lastIndexOf(ref);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [active]);
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
