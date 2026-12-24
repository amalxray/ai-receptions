import { describe, expect, it } from 'vitest';
import { dynamic as googleCalendarCronDynamic } from '@/app/api/cron/google-calendar-sync/route';
import { dynamic as notificationCronDynamic } from '@/app/api/cron/notifications/route';
import { dynamic as articleGenerationCronDynamic } from '@/app/api/cron/generate-articles/route';
import { dynamic as invitationCronDynamic } from '@/app/api/cron/expire-invitations/route';
import { dynamic as storageCronDynamic } from '@/app/api/cron/storage-usage-alerts/route';
import { dynamic as weeklyReportCronDynamic } from '@/app/api/cron/weekly-report/route';

describe('side-effecting Cron route build isolation', () => {
  it('exports force-dynamic from every side-effecting Cron route so Next cannot prerender its handler', () => {
    expect(googleCalendarCronDynamic).toBe('force-dynamic');
    expect(notificationCronDynamic).toBe('force-dynamic');
    expect(articleGenerationCronDynamic).toBe('force-dynamic');
    expect(invitationCronDynamic).toBe('force-dynamic');
    expect(storageCronDynamic).toBe('force-dynamic');
    expect(weeklyReportCronDynamic).toBe('force-dynamic');
  });
});
