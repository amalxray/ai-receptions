import { google } from 'googleapis';
import { getGoogleExternalAccountClient, getGoogleProjectId } from '@/lib/services/googleWif';

export type Ga4Summary = {
  propertyId: string;
  activeUsers: number;
  sessions: number;
  screenPageViews: number;
};

function propertyId(): string {
  const id = process.env.GOOGLE_ANALYTICS_PROPERTY_ID?.trim();
  if (!id) throw new Error('GOOGLE_ANALYTICS_PROPERTY_ID is not configured');
  return id;
}

export async function getGa4Summary(from: string, to: string): Promise<Ga4Summary> {
  const auth = await getGoogleExternalAccountClient();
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
}

export function getGa4ReadProjectId(): string {
  return getGoogleProjectId();
}
