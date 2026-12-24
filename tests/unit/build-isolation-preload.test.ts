import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('isolated Next build environment', () => {
  it('overrides dotenv-provided production credentials and blocks external network requests', () => {
    const preload = path.resolve(process.cwd(), 'scripts/build-isolation-preload.cjs');
    const child = spawnSync(process.execPath, [
      '--require', preload,
      '-e',
      [
        "require('@next/env').loadEnvConfig(process.cwd());",
        "if (process.env.NEXT_PUBLIC_SUPABASE_URL !== 'http://127.0.0.1:1') process.exit(2);",
        "if (process.env.SUPABASE_SERVICE_ROLE_KEY !== 'build-isolation-disabled') process.exit(3);",
        "if (process.env.CRON_SECRET !== 'build-isolation-cron-secret') process.exit(4);",
        "const assertBlocked = async (run, protocol) => { try { await run(); process.exit(5); } catch (error) { if (!String(error.message).includes('Build isolation blocked external ' + protocol + ' access')) process.exit(6); } };",
        "(async () => {",
        "  await assertBlocked(() => fetch('https://example.invalid/side-effect'), 'fetch');",
        "  await assertBlocked(() => require('node:https').request('https://example.invalid/side-effect'), 'https');",
        "  await assertBlocked(() => require('node:http').request('http://example.invalid/side-effect'), 'http');",
        "  await assertBlocked(() => require('node:net').connect(443, 'example.invalid'), 'socket');",
        "  process.stdout.write('isolated');",
        "})().catch(() => process.exit(7));",
      ].join('\n'),
    ], { encoding: 'utf8', timeout: 10_000 });

    expect(child.error).toBeUndefined();
    expect(child.status).toBe(0);
    expect(child.stdout).toBe('isolated');
  });
});
