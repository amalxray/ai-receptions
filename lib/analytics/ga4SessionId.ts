export const ANALYTICS_CONSENT_STORAGE_KEY = 'dentairec-analytics-consent';

export type AnalyticsConsent = 'granted' | 'denied' | 'unknown';

type Gtag = {
  (
    command: 'get',
    targetId: string,
    fieldName: 'session_id',
    callback: (value: unknown) => void,
  ): void;
  (
    command: 'consent',
    action: 'update',
    parameters: { analytics_storage: 'granted' | 'denied' },
  ): void;
};

export function readAnalyticsConsent(): AnalyticsConsent {
  if (typeof window === 'undefined') return 'unknown';
  try {
    const value = window.localStorage.getItem(ANALYTICS_CONSENT_STORAGE_KEY);
    return value === 'granted' || value === 'denied' ? value : 'unknown';
  } catch {
    return 'unknown';
  }
}

export function hasAnalyticsConsent(): boolean {
  return readAnalyticsConsent() === 'granted';
}

export function saveAnalyticsConsent(consent: Exclude<AnalyticsConsent, 'unknown'>): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(ANALYTICS_CONSENT_STORAGE_KEY, consent);
    return true;
  } catch {
    return false;
  }
}

export function updateGoogleAnalyticsConsent(consent: 'granted' | 'denied'): void {
  if (typeof window === 'undefined') return;
  const gtag = (window as Window & { gtag?: Gtag }).gtag;
  if (typeof gtag !== 'function') return;
  try {
    gtag('consent', 'update', { analytics_storage: consent });
  } catch {
    return;
  }
}

export function normalizeGa4SessionId(value: unknown): string | null {
  const sessionId = typeof value === 'number' && Number.isSafeInteger(value)
    ? String(value)
    : typeof value === 'string'
      ? value.trim()
      : '';
  if (!/^\d{1,15}$/.test(sessionId)) return null;
  const numericId = Number(sessionId);
  return Number.isSafeInteger(numericId) && numericId > 0 ? sessionId : null;
}

export function isGa4SessionWithinAttributionWindow(
  value: unknown,
  nowMs = Date.now(),
): boolean {
  const sessionId = normalizeGa4SessionId(value);
  if (!sessionId || !Number.isFinite(nowMs)) return false;
  const sessionStartedAtMs = Number(sessionId) * 1000;
  const sessionAgeMs = nowMs - sessionStartedAtMs;
  return sessionAgeMs >= 0 && sessionAgeMs <= 24 * 60 * 60 * 1000;
}

export function getAttributableGa4SessionId(value: unknown, nowMs = Date.now()): string | null {
  const sessionId = normalizeGa4SessionId(value);
  return sessionId && isGa4SessionWithinAttributionWindow(sessionId, nowMs)
    ? sessionId
    : null;
}

export async function getGa4SessionId(): Promise<string | null> {
  if (typeof window === 'undefined' || !hasAnalyticsConsent()) return null;
  const measurementId = process.env.NEXT_PUBLIC_GA_ID?.trim();
  if (!measurementId) return null;

  const browserWindow = window as Window & { gtag?: Gtag };
  return new Promise((resolve) => {
    let settled = false;
    const timeout = window.setTimeout(() => finish(null), 1000);
    const finish = (value: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      resolve(getAttributableGa4SessionId(value));
    };
    const readSession = () => {
      if (settled) return;
      if (!hasAnalyticsConsent()) {
        finish(null);
        return;
      }
      if (typeof browserWindow.gtag === 'function') {
        try {
          browserWindow.gtag('get', measurementId, 'session_id', finish);
        } catch {
          finish(null);
        }
        return;
      }
      window.setTimeout(readSession, 25);
    };
    readSession();
  });
}
