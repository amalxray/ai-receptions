import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { google } from 'googleapis';
import { supabaseAdmin } from '@/lib/supabase/admin';

const SEARCH_CONSOLE_READONLY_SCOPE =
  'https://www.googleapis.com/auth/webmasters.readonly';
const STATE_TTL_SECONDS = 30 * 60;

type OAuthState = {
  admin_id: string;
  user_id: string;
  iat: number;
  exp: number;
  nonce: string;
};

type EncryptedEnvelope = {
  version: 1;
  iv: string;
  tag: string;
  ciphertext: string;
};

type SearchConsoleTokens = {
  access_token?: string;
  refresh_token?: string;
  expiry_date?: number;
  token_type?: string;
  scope?: string;
  email?: string;
};

function encryptionKey(): Buffer {
  const raw = process.env.GOOGLE_SEARCH_CONSOLE_TOKEN_ENCRYPTION_KEY?.trim();
  if (!raw) throw new Error('GOOGLE_SEARCH_CONSOLE_TOKEN_ENCRYPTION_KEY is not configured');
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) {
    throw new Error('GOOGLE_SEARCH_CONSOLE_TOKEN_ENCRYPTION_KEY must be 32 bytes Base64');
  }
  return key;
}

export function getMissingSearchConsoleOAuthSettings(): string[] {
  const missing: string[] = [];
  if (!process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID?.trim()) {
    missing.push('GOOGLE_SEARCH_CONSOLE_CLIENT_ID');
  }
  if (!process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET?.trim()) {
    missing.push('GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET');
  }
  if (!process.env.GOOGLE_SEARCH_CONSOLE_REDIRECT_URI?.trim()) {
    missing.push('GOOGLE_SEARCH_CONSOLE_REDIRECT_URI');
  }
  const rawKey = process.env.GOOGLE_SEARCH_CONSOLE_TOKEN_ENCRYPTION_KEY?.trim();
  if (!rawKey) {
    missing.push('GOOGLE_SEARCH_CONSOLE_TOKEN_ENCRYPTION_KEY');
  } else {
    try {
      if (Buffer.from(rawKey, 'base64').length !== 32) {
        missing.push('GOOGLE_SEARCH_CONSOLE_TOKEN_ENCRYPTION_KEY (32-byte Base64)');
      }
    } catch {
      missing.push('GOOGLE_SEARCH_CONSOLE_TOKEN_ENCRYPTION_KEY (32-byte Base64)');
    }
  }
  return missing;
}

export function isSearchConsoleOAuthConfigured(): boolean {
  return getMissingSearchConsoleOAuthSettings().length === 0;
}

function oauthClient(redirectUri?: string): InstanceType<typeof google.auth.OAuth2> {
  const clientId = process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET?.trim();
  const configuredRedirect = process.env.GOOGLE_SEARCH_CONSOLE_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !configuredRedirect) {
    throw new Error('Search Console OAuth settings are incomplete');
  }
  return new google.auth.OAuth2(clientId, clientSecret, redirectUri ?? configuredRedirect);
}

function signState(payload: OAuthState): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', encryptionKey()).update(`${header}.${body}`).digest();
  return `${header}.${body}.${signature.toString('base64url')}`;
}

export function verifySearchConsoleOAuthState(state: string): OAuthState | null {
  const [header, body, signature, extra] = state.split('.');
  if (!header || !body || !signature || extra) return null;
  const expected = createHmac('sha256', encryptionKey()).update(`${header}.${body}`).digest();
  const supplied = Buffer.from(signature, 'base64url');
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  try {
    const decodedHeader = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as { alg?: string; typ?: string };
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as OAuthState;
    const now = Math.floor(Date.now() / 1000);
    if (
      decodedHeader.alg !== 'HS256'
      || decodedHeader.typ !== 'JWT'
      || typeof payload.admin_id !== 'string'
      || typeof payload.user_id !== 'string'
      || typeof payload.iat !== 'number'
      || typeof payload.exp !== 'number'
      || payload.exp <= now
      || payload.iat > now + 60
      || payload.exp - payload.iat > STATE_TTL_SECONDS
      || typeof payload.nonce !== 'string'
    ) return null;
    return payload;
  } catch {
    return null;
  }
}

export function createSearchConsoleAuthorizationUrl(adminId: string, userId: string): string {
  const now = Math.floor(Date.now() / 1000);
  const state = signState({
    admin_id: adminId,
    user_id: userId,
    iat: now,
    exp: now + STATE_TTL_SECONDS,
    nonce: randomBytes(24).toString('base64url'),
  });
  const client = oauthClient();
  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: true,
    scope: [SEARCH_CONSOLE_READONLY_SCOPE],
    state,
  });
}

function sealCredentials(tokens: SearchConsoleTokens): EncryptedEnvelope {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(tokens), 'utf8'), cipher.final()]);
  return {
    version: 1,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

function openCredentials(value: unknown): SearchConsoleTokens | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const envelope = value as Partial<EncryptedEnvelope>;
  if (
    envelope.version !== 1
    || typeof envelope.iv !== 'string'
    || typeof envelope.tag !== 'string'
    || typeof envelope.ciphertext !== 'string'
  ) return null;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      encryptionKey(),
      Buffer.from(envelope.iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    const tokens = JSON.parse(plaintext) as SearchConsoleTokens;
    return typeof tokens.refresh_token === 'string' && tokens.refresh_token ? tokens : null;
  } catch {
    return null;
  }
}

export async function finishSearchConsoleAuthorization(code: string): Promise<{ email: string }> {
  const client = oauthClient();
  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) {
    throw new Error('GOOGLE_REFRESH_TOKEN_NOT_RETURNED');
  }
  if (!tokens.access_token) throw new Error('GOOGLE_ACCESS_TOKEN_NOT_RETURNED');
  const profile = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  if (!profile.ok) throw new Error('GOOGLE_OWNER_PROFILE_READ_FAILED');
  const body: unknown = await profile.json();
  if (!body || typeof body !== 'object' || !('email' in body) || typeof body.email !== 'string') {
    throw new Error('GOOGLE_OWNER_EMAIL_NOT_RETURNED');
  }
  const connectedAt = new Date().toISOString();
  const credentials: SearchConsoleTokens = {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expiry_date: tokens.expiry_date ?? undefined,
    token_type: tokens.token_type ?? undefined,
    scope: tokens.scope ?? SEARCH_CONSOLE_READONLY_SCOPE,
    email: body.email,
  };
  const { error } = await supabaseAdmin
    .from('search_console_oauth_credentials')
    .upsert({
      id: 1,
      encrypted_credentials: sealCredentials(credentials),
      connected_email: body.email,
      connected_at: connectedAt,
      updated_at: connectedAt,
    }, { onConflict: 'id' });
  if (error) throw error;
  return { email: body.email };
}

export async function getSearchConsoleOAuthStatus(): Promise<{
  connected: boolean;
  email: string | null;
  connected_at: string | null;
}> {
  if (!isSearchConsoleOAuthConfigured()) {
    return { connected: false, email: null, connected_at: null };
  }
  const { data, error } = await supabaseAdmin
    .from('search_console_oauth_credentials')
    .select('encrypted_credentials, connected_email, connected_at')
    .eq('id', 1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { connected: false, email: null, connected_at: null };
  const credentials = openCredentials(data.encrypted_credentials);
  return {
    connected: Boolean(credentials?.refresh_token),
    email: typeof data.connected_email === 'string' ? data.connected_email : credentials?.email ?? null,
    connected_at: typeof data.connected_at === 'string' ? data.connected_at : null,
  };
}

export async function getSearchConsoleOAuthClient(): Promise<InstanceType<typeof google.auth.OAuth2> | null> {
  if (!isSearchConsoleOAuthConfigured()) return null;
  const { data, error } = await supabaseAdmin
    .from('search_console_oauth_credentials')
    .select('encrypted_credentials')
    .eq('id', 1)
    .maybeSingle();
  if (error) throw error;
  const tokens = openCredentials(data?.encrypted_credentials);
  if (!tokens?.refresh_token) return null;

  const client = oauthClient();
  client.setCredentials({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expiry_date: tokens.expiry_date,
    token_type: tokens.token_type,
    scope: tokens.scope,
  });

  client.on('tokens', async (refreshed) => {
    const { data: latest } = await supabaseAdmin
      .from('search_console_oauth_credentials')
      .select('encrypted_credentials, connected_email, connected_at')
      .eq('id', 1)
      .maybeSingle();
    const latestTokens = openCredentials(latest?.encrypted_credentials);
    if (!latestTokens?.refresh_token) return;
    const merged: SearchConsoleTokens = {
      ...latestTokens,
      access_token: refreshed.access_token ?? latestTokens.access_token,
      refresh_token: refreshed.refresh_token ?? latestTokens.refresh_token,
      expiry_date: refreshed.expiry_date ?? latestTokens.expiry_date,
      token_type: refreshed.token_type ?? latestTokens.token_type,
      scope: refreshed.scope ?? latestTokens.scope,
    };
    await supabaseAdmin
      .from('search_console_oauth_credentials')
      .update({
        encrypted_credentials: sealCredentials(merged),
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1);
  });

  if (!tokens.access_token || !tokens.expiry_date || tokens.expiry_date <= Date.now() + 60_000) {
    await client.getAccessToken();
  }
  return client;
}
