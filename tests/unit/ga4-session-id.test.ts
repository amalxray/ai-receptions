import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getGa4SessionId,
  hasAnalyticsConsent,
  isGa4SessionWithinAttributionWindow,
  normalizeGa4SessionId,
  readAnalyticsConsent,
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
    expect(gtag).not.toHaveBeenCalled();
    expect(hasAnalyticsConsent()).toBe(false);
    expect(readAnalyticsConsent()).toBe('unknown');
  });

  it('reads the real session ID from gtag only after consent', async () => {
    const gtag = vi.fn((_command, _target, _field, callback: (value: unknown) => void) => {
      callback(Number(RECENT_SESSION_ID));
    });
    vi.stubGlobal('window', {
      localStorage: { getItem: () => 'granted' },
      gtag,
      setTimeout,
      clearTimeout,
    });
    vi.stubEnv('NEXT_PUBLIC_GA_ID', 'G-TEST123');

    await expect(getGa4SessionId()).resolves.toBe(RECENT_SESSION_ID);
    expect(gtag).toHaveBeenCalledWith('get', 'G-TEST123', 'session_id', expect.any(Function));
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

    const now = 2_000_000_000_000;
    const exactlyOneDayOld = String(now / 1000 - 24 * 60 * 60);
    const olderThanOneDay = String(now / 1000 - 24 * 60 * 60 - 1);
    expect(isGa4SessionWithinAttributionWindow(exactlyOneDayOld, now)).toBe(true);
    expect(isGa4SessionWithinAttributionWindow(olderThanOneDay, now)).toBe(false);
    expect(isGa4SessionWithinAttributionWindow(String(now / 1000 + 1), now)).toBe(false);
  });
});
