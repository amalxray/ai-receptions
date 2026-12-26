export const ANALYTICS_CONSENT_STORAGE_KEY = 'dentairec-analytics-consent';

export type AnalyticsConsent = 'granted' | 'denied' | 'unknown';

type Gtag = (...args: unknown[]) => void;

type Ga4Window = Window & {
  dataLayer?: object[];
  gtag?: Gtag;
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

export function clearAnalyticsConsent(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.removeItem(ANALYTICS_CONSENT_STORAGE_KEY);
    return true;
  } catch {
    return false;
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

export function normalizeGa4ClientId(value: unknown): string | null {
  const clientId = typeof value === 'string' ? value.trim() : '';
  return /^\d{1,20}\.\d{1,20}$/.test(clientId) ? clientId : null;
}

function getGa4Field(fieldName: 'client_id' | 'session_id'): Promise<string | null> {
  if (typeof window === 'undefined' || !hasAnalyticsConsent()) return Promise.resolve(null);
  const measurementId = process.env.NEXT_PUBLIC_GA_ID?.trim();
  if (!measurementId) return Promise.resolve(null);

  const browserWindow = window as Ga4Window;
  return new Promise((resolve) => {
    let settled = false;
    const timeout = window.setTimeout(() => finish(null), 5000);
    const finish = (value: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      resolve(fieldName === 'session_id'
        ? getAttributableGa4SessionId(value)
        : normalizeGa4ClientId(value));
    };
    const readSession = () => {
      if (settled) return;
      if (!hasAnalyticsConsent()) {
        finish(null);
        return;
      }
      if (typeof browserWindow.gtag === 'function') {
        try {
          browserWindow.gtag('get', measurementId, fieldName, finish);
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

export function getGa4ClientId(): Promise<string | null> {
  return getGa4Field('client_id');
}

export function getGa4SessionId(): Promise<string | null> {
  return getGa4Field('session_id');
}

export function sendGa4Event(
  eventName: string,
  parameters: Record<string, string | number | boolean> = {},
): boolean {
  if (typeof window === 'undefined' || !hasAnalyticsConsent()) return false;
  const gtag = (window as Ga4Window).gtag;
  if (typeof gtag !== 'function') return false;
  gtag('event', eventName, parameters);
  return true;
}
