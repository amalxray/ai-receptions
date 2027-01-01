import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/review-notification-retry.yml'), 'utf8');
const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));

describe('review notification scheduled fallback', () => {
  it('runs every ten minutes and supports manual dispatch', () => {
    expect(workflow).toContain("cron: '*/10 * * * *'");
    expect(workflow).toMatch(/^  workflow_dispatch:\s*$/m);
  });

  it('calls the protected endpoint using only the Actions secret with bounded retries', () => {
    expect(workflow).toContain('CRON_SECRET: ${{ secrets.CRON_SECRET }}');
    expect(workflow).toContain('https://www.dentairec.com/api/cron/review-notifications');
    expect(workflow).toContain('--request GET');
    expect(workflow).toContain('Authorization: Bearer ${CRON_SECRET}');
    expect(workflow).toContain('--connect-timeout 10');
    expect(workflow).toContain('--max-time 45');
    expect(workflow).toContain('--retry 2');
    expect(workflow).toContain('CRON_SECRET:-');
    expect(workflow).not.toMatch(/echo.*\$\{CRON_SECRET/);
  });

  it('removes only the review Cron from Vercel', () => {
    expect(vercel.crons.some((cron: { path: string }) => cron.path === '/api/cron/review-notifications')).toBe(false);
    expect(vercel.crons).toHaveLength(7);
  });
});
