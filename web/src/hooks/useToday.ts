import { useSyncExternalStore } from 'react';

/**
 * The current day as local midnight, kept current while the app stays open. An installed app can
 * sit in the background for days, and anything worked out from "now" at mount would still be
 * showing the day it was opened.
 */

function midnight(): number {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

let current = midnight();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function check(): void {
  const next = midnight();
  if (next !== current) {
    current = next;
    listeners.forEach((listener) => listener());
  }
  schedule();
}

function schedule(): void {
  clearTimeout(timer);
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  timer = setTimeout(check, next.getTime() - now.getTime() + 500);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    // Timers stop while the device sleeps, so look again whenever the app comes back.
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    check();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
      clearTimeout(timer);
    }
  };
}

/** Local midnight of today, in ms. Changes when the day does; use it as a memo dependency. */
export function useToday(): number {
  return useSyncExternalStore(subscribe, () => current);
}
