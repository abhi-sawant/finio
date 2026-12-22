const RELOADED_AT_KEY = 'finio-chunk-reload';
/** A second failure this soon means reloading didn't help. */
const RETRY_WINDOW_MS = 30_000;

/** Whether a failed page load is worth a reload, given when the last one happened. */
export function shouldReloadForChunk(lastReload: string | null, now: number): boolean {
  const last = Number(lastReload);
  return !last || now - last > RETRY_WINDOW_MS || now < last;
}

/**
 * After an update, a tab still running the old version can ask for a page file that is gone. The
 * address has already changed by then, so reloading opens that page in the new version. If it fails
 * again straight away the error goes to the ErrorBoundary instead of looping.
 */
export function reloadOnMissingChunk(): void {
  window.addEventListener('vite:preloadError', (event) => {
    try {
      if (!shouldReloadForChunk(sessionStorage.getItem(RELOADED_AT_KEY), Date.now())) return;
      sessionStorage.setItem(RELOADED_AT_KEY, String(Date.now()));
    } catch {
      return; // Without storage there is no way to stop a loop.
    }
    event.preventDefault();
    window.location.reload();
  });
}
