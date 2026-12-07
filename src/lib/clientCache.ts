/**
 * MYlog Persistent Client Cache (localStorage SWR)
 * Stores last-known API payloads in localStorage so opening the app
 * renders real data in < 5ms while silently syncing fresh data in the background.
 */

export const CACHE_KEYS = {
  DASHBOARD: 'mylog_cache_dashboard_v1',
  AUDIT: 'mylog_cache_audit_v1',
  INPUT_PREFIX: 'mylog_cache_input_v1_',
  LAPORAN_PREFIX: 'mylog_cache_laporan_v1_',
  ANGGARAN_DASH_PREFIX: 'mylog_cache_anggaran_dash_v1_',
  DAILY_PREFIX: 'mylog_cache_daily_v1_',
} as const;

/**
 * Safely read a JSON value from localStorage (returns null on SSR or parse error).
 */
export function readClientCache<T = any>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Safely write a JSON value to localStorage (ignores quota errors).
 */
export function writeClientCache<T = any>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

/**
 * Invalidate operational caches after a write (save reading / fuel / opex / budget / audit)
 * so the next view fetches fresh totals while still keeping instant UI responsiveness.
 */
export function invalidateOperationalCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (
        k === CACHE_KEYS.DASHBOARD ||
        k === CACHE_KEYS.AUDIT ||
        k.startsWith(CACHE_KEYS.LAPORAN_PREFIX) ||
        k.startsWith(CACHE_KEYS.ANGGARAN_DASH_PREFIX) ||
        k.startsWith(CACHE_KEYS.DAILY_PREFIX)
      ) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore
  }
}
