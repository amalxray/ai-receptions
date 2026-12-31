import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const migrationName = '20261231000200_review_notification_delivery.sql';
const migrationPath = path.join(root, 'supabase', 'migrations', migrationName);
const migration = fs.readFileSync(migrationPath, 'utf8');

describe('review notification migration registration', () => {
  it('has one timestamped copy in Supabase CLI order', () => {
    const supabaseMigrations = path.join(root, 'supabase', 'migrations');
    const files = fs.readdirSync(supabaseMigrations).filter((file) => file.endsWith('.sql')).sort();
    const index = files.indexOf(migrationName);
    expect(index).toBeGreaterThan(files.indexOf('20261231000100_clinical_session_execution_deduplication.sql'));
    expect(fs.existsSync(path.join(root, 'db', 'migrations', '20261231_review_notification_delivery.sql'))).toBe(false);
    expect(files.filter((file) => file.includes('review_notification_delivery'))).toEqual([migrationName]);
    expect(fs.readFileSync(path.join(root, 'supabase', 'config.toml'), 'utf8')).toMatch(/\[db\.migrations\][\s\S]*?enabled = true/);
  });

  it('uses Supabase CLI migration history instead of the old direct SQL API path', () => {
    const script = fs.readFileSync(path.join(root, 'scripts', 'apply-migrations.mjs'), 'utf8');
    expect(script).toContain("['db', 'push', target]");
    expect(script).toContain('supabase/migrations/20261231000200_review_notification_delivery.sql');
    expect(script).toContain('Choose an explicit Supabase target');
    expect(script).not.toContain('api.supabase.com/v1/projects');
  });

  it('uses an atomic expiring lease and keeps delivery service-only', () => {
    expect(migration).toContain('notifications_inapp_source_review_uidx');
    expect(migration).toContain('review_id uuid primary key');
    expect(migration).toContain('for update skip locked');
    expect(migration).toContain('lease_expires_at <= now()');
    expect(migration).toContain("interval '5 minutes'");
    expect(migration).toContain('revoke all on function public.claim_review_notification_outbox(uuid, integer) from public, anon, authenticated');
    expect(migration).toContain('grant execute on function public.claim_review_notification_outbox(uuid, integer) to service_role');
    expect(migration).toContain('after insert on public.clinic_reviews');
  });
});