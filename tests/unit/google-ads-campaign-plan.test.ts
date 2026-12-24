import { describe, expect, it } from 'vitest';
import {
  GOOGLE_ADS_CAMPAIGN_PLAN,
  GOOGLE_ADS_PAID_CAMPAIGN_DISABLED_REASON,
  GOOGLE_ADS_PAID_CAMPAIGN_ENABLED,
} from '@/lib/marketing/googleAdsCampaignPlan';

describe('Google Ads campaign readiness', () => {
  it('keeps paid Google Ads disabled under the free-plan constraint', () => {
    expect(GOOGLE_ADS_PAID_CAMPAIGN_ENABLED).toBe(false);
    expect(GOOGLE_ADS_CAMPAIGN_PLAN).toEqual([]);
    expect(GOOGLE_ADS_PAID_CAMPAIGN_DISABLED_REASON).toContain('مجانية');
  });
});
