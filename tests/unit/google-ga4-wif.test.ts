import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getVercelOidcToken: vi.fn(async ({ audience }: { audience: string }) => `oidc:${audience}`),
  fromJSON: vi.fn(),
  runReport: vi.fn(),
}));

vi.mock('@vercel/oidc', () => ({
  getVercelOidcToken: mocks.getVercelOidcToken,
}));

vi.mock('google-auth-library', () => ({
  ExternalAccountClient: {
    fromJSON: mocks.fromJSON,
  },
}));

vi.mock('googleapis', () => ({
  google: {
    analyticsdata: vi.fn(() => ({
      properties: {
        runReport: mocks.runReport,
      },
    })),
  },
}));

import { getGoogleExternalAccountClient } from '@/lib/services/googleWif';
import { getGa4Summary } from '@/lib/services/googleGa4';

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('GCP_AUDIENCE', 'https://iam.googleapis.com/projects/978109978083/locations/global/workloadIdentityPools/dentairec-vercel/providers/dentairec-production');
  vi.stubEnv('GOOGLE_SERVICE_ACCOUNT_EMAIL', 'dentairec-analytics@ai-receptions-512806.iam.gserviceaccount.com');
  vi.stubEnv('GOOGLE_ANALYTICS_PROPERTY_ID', '571217040');
  mocks.fromJSON.mockReturnValue({ getAccessToken: vi.fn(async () => 'google-access-token') });
  mocks.runReport.mockResolvedValue({
    data: {
      rows: [{ metricValues: [{ value: '12' }, { value: '34' }, { value: '56' }] }],
    },
  });
});

describe('Google WIF and GA4', () => {
  it('creates an ExternalAccountClient with Vercel custom audience', async () => {
    await getGoogleExternalAccountClient();
    const config = mocks.fromJSON.mock.calls[0]?.[0] as {
      subject_token_supplier: { getSubjectToken: () => Promise<string> };
    };
    await config.subject_token_supplier.getSubjectToken();
    expect(mocks.getVercelOidcToken).toHaveBeenCalledWith({
      audience: 'https://iam.googleapis.com/projects/978109978083/locations/global/workloadIdentityPools/dentairec-vercel/providers/dentairec-production',
    });
    expect(mocks.fromJSON).toHaveBeenCalledWith(expect.objectContaining({
      type: 'external_account',
      audience: '//iam.googleapis.com/projects/978109978083/locations/global/workloadIdentityPools/dentairec-vercel/providers/dentairec-production',
      scopes: ['https://www.googleapis.com/auth/analytics.readonly'],
      service_account_impersonation_url:
        'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/dentairec-analytics@ai-receptions-512806.iam.gserviceaccount.com:generateAccessToken',
    }));
  });

  it('reads only the configured GA4 property metrics', async () => {
    const result = await getGa4Summary('2026-12-01', '2026-12-21');
    expect(result).toEqual({
      propertyId: '571217040',
      activeUsers: 12,
      sessions: 34,
      screenPageViews: 56,
    });
    expect(mocks.runReport).toHaveBeenCalledWith(expect.objectContaining({
      property: 'properties/571217040',
    }));
  });
});
