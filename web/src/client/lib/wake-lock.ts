import { useEffect } from 'react';

/** Keeps the screen on while `active`. Silently does nothing without Wake Lock support. */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !navigator.wakeLock) return;
    let sentinel: WakeLockSentinel | null = null;
    let disposed = false;

    const request = async () => {
      try {
        const s = await navigator.wakeLock.request('screen');
        if (disposed) {
          await s.release().catch(() => undefined);
        } else {
          sentinel = s;
        }
      } catch {
        // Rejected request (e.g. low battery): ignore.
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void request();
    };

    void request();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void sentinel?.release().catch(() => undefined);
      sentinel = null;
    };
  }, [active]);
}
