// Stack navigation. Screens underneath stay mounted (hidden) so "Back" is instant and keeps focus.
import { useEffect, useState } from 'preact/hooks';

let stack = [{ name: 'home', params: {}, key: 0 }];
let seq = 1;
const subs = new Set();
const emit = () => subs.forEach((f) => f(stack));

export function push(name, params = {}) {
  stack = [...stack, { name, params, key: seq++ }];
  emit();
}
export function replace(name, params = {}) {
  stack = [...stack.slice(0, -1), { name, params, key: seq++ }];
  emit();
}
export function back() {
  if (stack.length > 1) {
    stack = stack.slice(0, -1);
    emit();
    return true;
  }
  return false;
}
export function reset(name = 'home', params = {}) {
  stack = [{ name, params, key: seq++ }];
  emit();
}
export function useStack() {
  const [s, set] = useState(stack);
  useEffect(() => {
    subs.add(set);
    return () => subs.delete(set);
  }, []);
  return s;
}
