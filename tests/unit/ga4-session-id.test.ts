import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearAnalyticsConsent,
  getGa4ClientId,
  getGa4SessionId,
  hasAnalyticsConsent,
  isGa4SessionWithinAttributionWindow,
  normalizeGa4ClientId,
  normalizeGa4SessionId,
  readAnalyticsConsent,
  sendGa4Event,
  saveAnalyticsConsent,
} from '@/lib/analytics/ga4SessionId';

const RECENT_SESSION_ID = String(Math.floor(Date.now() / 1000) - 60);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('GA4 session ID consent and validation', () => {
  it('requires explicit analytics consent before reading gtag', async () => {
    const gtag = vi.fn();
    vi.stubGlobal('window', {
      localStorage: { getItem: () => null },
      gtag,
    });
    vi.stubEnv('NEXT_PUBLIC_GA_ID', 'G-TEST123');

    await expect(getGa4SessionId()).resolves.toBeNull();
    await expect(getGa4ClientId()).resolves.toBeNull();
    expect(gtag).not.toHaveBeenCalled();
    expect(hasAnalyticsConsent()).toBe(false);
    expect(readAnalyticsConsent()).toBe('unknown');
  });

  it('reads the real session ID from gtag only after consent', async () => {
    const gtag = vi.fn((_command, _target, field: string, callback: (value: unknown) => void) => {
      callback(field === 'session_id' ? Number(RECENT_SESSION_ID) : '123456789.987654321');
    });
    vi.stubGlobal('window', {
      localStorage: { getItem: () => 'granted' },
      gtag,
      setTimeout,
      clearTimeout,
    });
    vi.stubEnv('NEXT_PUBLIC_GA_ID', 'G-TEST123');

    await expect(getGa4SessionId()).resolves.toBe(RECENT_SESSION_ID);
    await expect(getGa4ClientId()).resolves.toBe('123456789.987654321');
    expect(gtag).toHaveBeenCalledWith('get', 'G-TEST123', 'session_id', expect.any(Function));
    expect(gtag).toHaveBeenCalledWith('get', 'G-TEST123', 'client_id', expect.any(Function));
  });

  it('persists consent choices and rejects malformed or expired session IDs', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    });

    expect(saveAnalyticsConsent('denied')).toBe(true);
    expect(readAnalyticsConsent()).toBe('denied');
    expect(normalizeGa4SessionId('not-a-session')).toBeNull();
    expect(normalizeGa4SessionId('9007199254740992')).toBeNull();
    expect(normalizeGa4ClientId('123456789.987654321')).toBe('123456789.987654321');
    expect(normalizeGa4ClientId('not-a-client-id')).toBeNull();

    const now = 2_000_000_000_000;
    const exactlyOneDayOld = String(now / 1000 - 24 * 60 * 60);
    const olderThanOneDay = String(now / 1000 - 24 * 60 * 60 - 1);
    expect(isGa4SessionWithinAttributionWindow(exactlyOneDayOld, now)).toBe(true);
    expect(isGa4SessionWithinAttributionWindow(olderThanOneDay, now)).toBe(false);
    expect(isGa4SessionWithinAttributionWindow(String(now / 1000 + 1), now)).toBe(false);
  });

  it('clears consent so analytics settings can be reopened without loading GA4', () => {
    const storage = new Map<string, string>([['dentairec-analytics-consent', 'granted']]);
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        removeItem: (key: string) => storage.delete(key),
      },
    });

    expect(clearAnalyticsConsent()).toBe(true);
    expect(readAnalyticsConsent()).toBe('unknown');
  });

  it('does not queue events after consent is declined or revoked', () => {
    let consent = 'denied';
    const gtag = vi.fn();
    vi.stubGlobal('window', {
      localStorage: { getItem: () => consent },
      gtag,
    });

    expect(sendGa4Event('page_view')).toBe(false);
    consent = 'granted';
    expect(sendGa4Event('page_view')).toBe(true);
    consent = 'denied';
    expect(sendGa4Event('page_view')).toBe(false);
    expect(gtag).toHaveBeenCalledTimes(1);
  });
});
