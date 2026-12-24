import { describe, expect, it } from 'vitest';
import {
  buildDirectOutreachMessage,
  buildFreeChannelHref,
  FREE_ACQUISITION_CHANNELS,
  getFreeAcquisitionChannel,
} from '@/lib/marketing/freeAcquisitionChannels';
import { sanitizeMarketingAttribution } from '@/lib/analytics/marketingAttribution';
import { buyerIntentHref } from '@/lib/marketing/buyerIntentSolutions';

describe('free acquisition channels', () => {
  it('covers SEO, ChatGPT, Gemini, direct outreach, and professional platforms', () => {
    expect(FREE_ACQUISITION_CHANNELS.map((channel) => channel.id)).toEqual([
      'google_seo',
      'chatgpt',
      'gemini',
      'direct_outreach',
      'professional_platform',
    ]);
    expect(FREE_ACQUISITION_CHANNELS.every((channel) => channel.readyForExecution)).toBe(true);
  });

  it('creates tracked registration and lead links for free channels', () => {
    expect(buildFreeChannelHref('google_seo', 'register')).toBe(
      '/register?source=google_seo&utm_source=google_seo&utm_campaign=free-seo-clinic-acquisition&utm_content=after-hours-reception',
    );
    expect(buildFreeChannelHref('gemini', 'lead')).toContain(
      '/?source=gemini',
    );
    expect(buyerIntentHref('after-hours-reception', 'register', 'chatgpt')).toBe(
      '/register?source=chatgpt&utm_content=after-hours-reception',
    );
  });

  it('accepts free-channel attribution sources without paid media values', () => {
    expect(sanitizeMarketingAttribution({
      source: 'direct_outreach',
      utm_source: 'direct_outreach',
      utm_campaign: 'free-direct-clinic-outreach',
    })).toEqual({
      source: 'direct_outreach',
      utm_source: 'direct_outreach',
      utm_campaign: 'free-direct-clinic-outreach',
    });
  });

  it('builds a reviewable direct outreach message without sending it', () => {
    const message = buildDirectOutreachMessage('عيادة النور');
    expect(message).toContain('عيادة النور');
    expect(message).toContain('/solutions/after-hours-reception');
    expect(message).toContain('/?source=direct_outreach');
    expect(message).toContain('التواصل المباشر');
    expect(getFreeAcquisitionChannel('direct_outreach').nextStep).toBe('lead');
  });
});
