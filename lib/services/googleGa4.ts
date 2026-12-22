import { google } from 'googleapis';
import { getGoogleExternalAccountClient, getGoogleProjectId } from '@/lib/services/googleWif';

export type Ga4Summary = {
  propertyId: string;
  activeUsers: number;
  sessions: number;
  screenPageViews: number;
};

export type Ga4ReadStage = 'wif_access_token' | 'ga4_data_api';

export class Ga4ReadError extends Error {
  constructor(
    readonly stage: Ga4ReadStage,
    originalError: unknown,
  ) {
    super(originalError instanceof Error ? originalError.message : 'Unknown error');
    this.name = 'Ga4ReadError';
  }
}

function propertyId(): string {
  const id = process.env.GOOGLE_ANALYTICS_PROPERTY_ID?.trim();
  if (!id) throw new Error('GOOGLE_ANALYTICS_PROPERTY_ID is not configured');
  return id;
}

export async function getGa4Summary(from: string, to: string): Promise<Ga4Summary> {
  let auth: Awaited<ReturnType<typeof getGoogleExternalAccountClient>>;
  try {
    auth = await getGoogleExternalAccountClient();
    await auth.getAccessToken();
  } catch (error) {
    throw new Ga4ReadError('wif_access_token', error);
  }

  try {
    const analyticsData = google.analyticsdata({ version: 'v1beta', auth });
    const response = await analyticsData.properties.runReport({
      property: `properties/${propertyId()}`,
      requestBody: {
        dateRanges: [{ startDate: from, endDate: to }],
        metrics: [
          { name: 'activeUsers' },
          { name: 'sessions' },
          { name: 'screenPageViews' },
        ],
      },
    });

    const row = response.data.rows?.[0];
    const values = row?.metricValues?.map((value) => Number(value.value ?? 0)) ?? [0, 0, 0];

    return {
      propertyId: propertyId(),
      activeUsers: values[0] ?? 0,
      sessions: values[1] ?? 0,
      screenPageViews: values[2] ?? 0,
    };
  } catch (error) {
    throw new Ga4ReadError('ga4_data_api', error);
  }
}

export function getGa4ReadProjectId(): string {
  return getGoogleProjectId();
}
