import { describe, expect, it } from 'vitest';
import {
  buildGa4PurchasePayload,
  validateGa4PurchasePayloadWithDebugEndpoint,
} from '@/lib/analytics/ga4MeasurementProtocol';

const hasGa4Credentials = Boolean(
  process.env.NEXT_PUBLIC_GA_ID?.trim() &&
  process.env.GA4_MEASUREMENT_PROTOCOL_API_SECRET?.trim(),
);
const liveDebugTest = hasGa4Credentials ? it : it.skip;

describe('GA4 Measurement Protocol debug validation', () => {
  liveDebugTest(
    'accepts the production purchase payload shape without collecting an event',
    async () => {
      const payload = buildGa4PurchasePayload({
        clientId: '123456789.987654321',
        transactionId: `debug-validation-${Date.now()}`,
        planId: 'advanced',
        value: 69,
        currency: 'USD',
        acquisitionSource: 'buyer_intent',
        solutionSlug: 'after-hours-reception',
      });

      await expect(validateGa4PurchasePayloadWithDebugEndpoint(payload)).resolves.toEqual([]);
    },
    20_000,
  );
});
