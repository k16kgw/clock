// Screen wake lock (keep the display on), where the browser supports it.

/**
 * @param {() => boolean} isWanted  whether the lock is still wanted when the request resolves
 * @returns {{ acquire: () => Promise<void>, release: () => void }}
 */
export function createWakeLock(isWanted) {
  let sentinel = null;
  let token = 0; // invalidates requests that resolve after release()

  async function acquire() {
    if (!("wakeLock" in navigator) || sentinel || document.hidden) return;
    const mine = ++token;
    try {
      const s = await navigator.wakeLock.request("screen");
      if (mine !== token || !isWanted()) {
        s.release().catch(() => {});
        return;
      }
      sentinel = s;
      s.addEventListener("release", () => { if (sentinel === s) sentinel = null; });
    } catch { /* not allowed (e.g. battery saver) - ignore */ }
  }

  function release() {
    token += 1;
    if (sentinel) sentinel.release().catch(() => {});
    sentinel = null;
  }

  return { acquire, release };
}
