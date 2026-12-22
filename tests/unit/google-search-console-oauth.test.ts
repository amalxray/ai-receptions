import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  upsert: vi.fn(),
  getToken: vi.fn(),
  profileFetch: vi.fn(),
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: vi.fn(() => ({
      upsert: mocks.upsert,
      select: vi.fn(),
      update: vi.fn(),
    })),
  },
}));

vi.mock('googleapis', () => ({
  google: {
    auth: {
      OAuth2: class {
        generateAuthUrl(options: Record<string, unknown>) {
          return `https://accounts.google.test/auth?scope=${encodeURIComponent(
            String((options.scope as string[])[0]),
          )}&state=${String(options.state)}`;
        }
        async getToken(code: string) {
          return mocks.getToken(code);
        }
        setCredentials() {}
        on() {}
        async getAccessToken() {
          return { token: 'access-token' };
        }
      },
    },
  },
}));

import {
  createSearchConsoleAuthorizationUrl,
  finishSearchConsoleAuthorization,
  getMissingSearchConsoleOAuthSettings,
  verifySearchConsoleOAuthState,
} from '@/lib/services/googleSearchConsoleOAuth';

beforeEach(() => {
  vi.clearAllMocks();
  process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID = 'search-console-client';
  process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET = 'search-console-secret';
  process.env.GOOGLE_SEARCH_CONSOLE_REDIRECT_URI =
    'https://example.test/api/admin/seo/search-console/oauth/callback';
  process.env.GOOGLE_SEARCH_CONSOLE_TOKEN_ENCRYPTION_KEY =
    Buffer.alloc(32, 7).toString('base64');
  mocks.upsert.mockResolvedValue({ error: null });
  mocks.getToken.mockResolvedValue({
    tokens: {
      access_token: 'access-token',
      refresh_token: 'refresh-token',
      expiry_date: Date.now() + 3_600_000,
      scope: 'https://www.googleapis.com/auth/webmasters.readonly',
    },
  });
  mocks.profileFetch.mockResolvedValue({
    ok: true,
    json: async () => ({ email: 'owner@example.test' }),
  });
  vi.stubGlobal('fetch', mocks.profileFetch);
});

describe('Search Console OAuth', () => {
  it('requires the separate OAuth settings', () => {
    delete process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID;
    expect(getMissingSearchConsoleOAuthSettings()).toContain(
      'GOOGLE_SEARCH_CONSOLE_CLIENT_ID',
    );
  });

  it('creates a readonly scope authorization URL with a signed state', () => {
    const url = createSearchConsoleAuthorizationUrl('admin-1', 'user-1');
    expect(url).toContain('webmasters.readonly');
    const state = new URL(url).searchParams.get('state');
    expect(state).toBeTruthy();
    expect(verifySearchConsoleOAuthState(state ?? '')).toMatchObject({
      admin_id: 'admin-1',
      user_id: 'user-1',
    });
  });

  it('exchanges a code and stores only an encrypted central credential envelope', async () => {
    const result = await finishSearchConsoleAuthorization('authorization-code');
    expect(result.email).toBe('owner@example.test');
    expect(mocks.getToken).toHaveBeenCalledWith('authorization-code');
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    const payload = mocks.upsert.mock.calls[0][0];
    expect(payload.id).toBe(1);
    expect(payload.encrypted_credentials).toMatchObject({
      version: 1,
      iv: expect.any(String),
      tag: expect.any(String),
      ciphertext: expect.any(String),
    });
    expect(JSON.stringify(payload)).not.toContain('refresh-token');
  });

  it('rejects an authorization response without a refresh token', async () => {
    mocks.getToken.mockResolvedValueOnce({
      tokens: { access_token: 'access-token', refresh_token: undefined },
    });
    await expect(finishSearchConsoleAuthorization('code')).rejects.toThrow(
      'GOOGLE_REFRESH_TOKEN_NOT_RETURNED',
    );
  });
});
