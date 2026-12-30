/**
 * Safe browser storage wrapper that gracefully handles private browsing,
 * disabled storage, quota limits, and malformed JSON.
 */

export function isStorageAvailable(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const probeKey = '__road_editor_storage_probe__';
    window.localStorage.setItem(probeKey, '1');
    window.localStorage.removeItem(probeKey);
    return true;
  } catch {
    return false;
  }
}

export function safeGetItem(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeSetItem(key: string, value: string): { ok: boolean; error?: string } {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ok: false, error: 'Browser storage is unavailable.' };
    }
    window.localStorage.setItem(key, value);
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof DOMException && (err.name === 'QuotaExceededError' || err.code === 22)
        ? 'Browser storage quota exceeded.'
        : 'Unable to save to browser storage.';
    return { ok: false, error: message };
  }
}

export function safeRemoveItem(key: string): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function safeReadJSON<T>(key: string): T | null {
  const raw = safeGetItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function safeWriteJSON(key: string, value: unknown): { ok: boolean; error?: string } {
  try {
    const serialized = JSON.stringify(value);
    return safeSetItem(key, serialized);
  } catch {
    return { ok: false, error: 'Unable to serialize data for storage.' };
  }
}
