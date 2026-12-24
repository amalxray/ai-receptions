// Required with NODE_OPTIONS=--require before `next build` in this workspace.
// Non-empty sentinels take precedence over .env.local/.env in @next/env, while
// the network guards prevent accidental access to remote databases/providers.
const DISABLED = 'build-isolation-disabled';
const fs = require('node:fs');

Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:1',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: DISABLED,
  SUPABASE_SERVICE_ROLE_KEY: DISABLED,
  SUPABASE_SETUP_TOKEN: DISABLED,
  CRON_SECRET: 'build-isolation-cron-secret',
  OPENAI_API_KEY: DISABLED,
  GEMINI_API_KEY: DISABLED,
  GEMINI_API_KEY_FALLBACK: DISABLED,
  GROQ_API_KEY: DISABLED,
  ANTHROPIC_API_KEY: DISABLED,
  STRIPE_SECRET_KEY: DISABLED,
  STRIPE_WEBHOOK_SECRET: DISABLED,
  PADDLE_CLIENT_TOKEN: 'test_build_isolation',
  PADDLE_ENV: 'sandbox',
  NEXT_PUBLIC_APP_URL: 'http://127.0.0.1:1',
  APP_URL: 'http://127.0.0.1:1',
  VERCEL_ENV: 'development',
  NEXT_TELEMETRY_DISABLED: '1',
});

function hostnameFrom(input) {
  try {
    const value = input instanceof URL ? input.href
      : typeof input === 'string' ? input
        : input && typeof input.url === 'string' ? input.url : null;
    return value ? new URL(value).hostname : null;
  } catch {
    return null;
  }
}

function assertLoopback(hostname, protocol = 'http') {
  if (hostname && ['localhost', '127.0.0.1', '::1'].includes(hostname.replace(/^\[|\]$/g, ''))) return;
  const message = `Build isolation blocked external ${protocol} access to ${hostname ?? 'unknown host'}`;
  const attemptsFile = process.env.BUILD_ISOLATION_ATTEMPTS_FILE;
  if (attemptsFile) fs.appendFileSync(attemptsFile, `${message}\n`);
  throw new Error(message);
}

if (typeof globalThis.fetch === 'function' && !globalThis.fetch.__buildIsolationGuard) {
  const originalFetch = globalThis.fetch;
  const guardedFetch = async (input, init) => {
    const hostname = hostnameFrom(input);
    assertLoopback(hostname, 'fetch');
    return originalFetch(input, init);
  };
  guardedFetch.__buildIsolationGuard = true;
  globalThis.fetch = guardedFetch;
}

for (const moduleName of ['node:http', 'node:https']) {
  const httpModule = require(moduleName);
  const protocol = moduleName === 'node:https' ? 'https' : 'http';
  for (const method of ['request', 'get']) {
    const original = httpModule[method];
    if (original.__buildIsolationGuard) continue;
    const guarded = function guardedBuildIsolatedRequest(...args) {
      let hostname = null;
      for (const arg of args) {
        if (typeof arg === 'string' || arg instanceof URL) {
          hostname = hostnameFrom(arg);
          if (hostname) break;
        }
        if (arg && typeof arg === 'object' && (arg.hostname || arg.host)) {
          hostname = String(arg.hostname ?? arg.host).replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
          break;
        }
      }
      assertLoopback(hostname ?? 'localhost', protocol);
      return original.apply(this, args);
    };
    guarded.__buildIsolationGuard = true;
    httpModule[method] = guarded;
  }
}

const net = require('node:net');
for (const method of ['connect', 'createConnection']) {
  const original = net[method];
  if (original.__buildIsolationGuard) continue;
  const guarded = function guardedBuildIsolatedSocket(...args) {
    const options = args.find((arg) => arg && typeof arg === 'object' && !Array.isArray(arg));
    let hostname = options?.host ?? options?.hostname ?? null;
    if (!hostname && typeof args[1] === 'string') hostname = args[1];
    if (!hostname && !options?.path && !args.some((arg) => arg && typeof arg === 'object' && arg.path)) {
      hostname = 'localhost';
    }
    if (hostname) assertLoopback(String(hostname).replace(/^\[|\]$/g, ''), 'socket');
    else if (options?.path || args.some((arg) => arg && typeof arg === 'object' && arg.path)) {
      return original.apply(this, args);
    }
    return original.apply(this, args);
  };
  guarded.__buildIsolationGuard = true;
  net[method] = guarded;
}

const tls = require('node:tls');
const originalTlsConnect = tls.connect;
if (!originalTlsConnect.__buildIsolationGuard) {
  const guardedTlsConnect = function guardedBuildIsolatedTls(...args) {
    const options = args.find((arg) => arg && typeof arg === 'object' && !Array.isArray(arg));
    let hostname = options?.host ?? options?.hostname ?? null;
    if (!hostname && typeof args[1] === 'string') hostname = args[1];
    assertLoopback(hostname ?? 'localhost', 'tls');
    return originalTlsConnect.apply(this, args);
  };
  guardedTlsConnect.__buildIsolationGuard = true;
  tls.connect = guardedTlsConnect;
}
