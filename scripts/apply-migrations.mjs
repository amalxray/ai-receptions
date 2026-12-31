import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const migrationFile = resolve(repoRoot, 'supabase/migrations/20261231000200_review_notification_delivery.sql');
const target = process.argv.slice(2).find((arg) => arg === '--local' || arg === '--linked');

if (!target) {
  console.error('Choose an explicit Supabase target: --local or --linked. No migration was run.');
  process.exitCode = 2;
} else if (!existsSync(migrationFile)) {
  console.error(`Required migration is missing: ${migrationFile}`);
  process.exitCode = 1;
} else {
  const args = ['db', 'push', target];
  if (process.argv.includes('--dry-run')) args.push('--dry-run');

  const result = spawnSync('supabase', args, {
    cwd: repoRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.error) {
    console.error(`Supabase CLI failed to start: ${result.error.message}`);
    process.exitCode = 1;
  } else {
    process.exitCode = result.status ?? 1;
  }
}