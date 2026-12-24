import { google } from 'googleapis';
import { getGoogleExternalAccountClient, getGoogleProjectId } from '@/lib/services/googleWif';

export type Ga4Summary = {
  propertyId: string;
  activeUsers: number;
  sessions: number;
  screenPageViews: number;
  period: { from: string; to: string; timezone: 'GA4 property timezone' };
  lastSuccessfulFetchAt: string;
  events: Array<{ name: string; count: number }>;
  trafficSources: Array<{ source: string; sessions: number }>;
  landingPages: Array<{ path: string; sessions: number }>;
  clinicFunnel: Record<string, number>;
  patientFunnel: Record<string, number>;
  purchaseMeasurementStatus: 'configured' | 'not_configured' | 'awaiting_attribution';
};

export type Ga4ReadStage = 'wif_access_token' | 'ga4_data_api';

const FUNNEL_EVENT_NAMES = [
  'buyer_solution_view',
  'buyer_intent_cta_click',
  'pricing_plan_click',
  'registration_started',
  'registration_completed',
  'trial_started',
  'contact_request_submitted',
  'begin_checkout',
  'purchase',
  'patient_discovery_view',
  'patient_clinic_view',
  'patient_booking_view',
  'patient_booking_request_submitted',
  'patient_appointment_confirmed',
  'commercial_article_cta_click',
  'patient_discovery_cta_click',
];

const CLINIC_FUNNEL_EVENTS = new Set([
  'buyer_solution_view',
  'buyer_intent_cta_click',
  'pricing_plan_click',
  'registration_started',
  'registration_completed',
  'trial_started',
  'contact_request_submitted',
  'begin_checkout',
  'purchase',
  'commercial_article_cta_click',
]);

function countByEvent(
  events: Array<{ name: string; count: number }>,
  allowedNames: Set<string>,
): Record<string, number> {
  return Object.fromEntries(
    events
      .filter(({ name }) => allowedNames.has(name))
      .map(({ name, count }) => [name, count]),
  );
}

function landingPath(value: string | undefined): string | null {
  if (!value || /[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/.test(value)) return null;
  try {
    const path = value.startsWith('/') ? value : new URL(value).pathname;
    const clean = path.split('?')[0];
    return clean.startsWith('/') && clean.length <= 200 ? clean : null;
  } catch {
    return null;
  }
}

function safeSource(value: string | undefined): string | null {
  if (!value || /[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/.test(value)) return null;
  if ((value.match(/\d/g) ?? []).length >= 7) return null;
  return value.slice(0, 100);
}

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
    const property = `properties/${propertyId()}`;
    const dateRanges = [{ startDate: from, endDate: to }];
    const [summaryResponse, eventResponse, sourceResponse, landingResponse] = await Promise.all([
      analyticsData.properties.runReport({
        property,
        requestBody: {
          dateRanges,
          metrics: [{ name: 'activeUsers' }, { name: 'sessions' }, { name: 'screenPageViews' }],
        },
      }),
      analyticsData.properties.runReport({
        property,
        requestBody: {
          dateRanges,
          dimensions: [{ name: 'eventName' }],
          metrics: [{ name: 'eventCount' }],
          limit: '100',
        },
      }),
      analyticsData.properties.runReport({
        property,
        requestBody: {
          dateRanges,
          dimensions: [{ name: 'sessionSourceMedium' }],
          metrics: [{ name: 'sessions' }],
          limit: '10',
        },
      }),
      analyticsData.properties.runReport({
        property,
        requestBody: {
          dateRanges,
          dimensions: [{ name: 'landingPagePlusQueryString' }],
          metrics: [{ name: 'sessions' }],
          limit: '10',
        },
      }),
    ]);

    const summaryValues = summaryResponse.data.rows?.[0]?.metricValues
      ?.map((value) => Number(value.value ?? 0)) ?? [0, 0, 0];
    const eventRows = eventResponse.data.rows ?? [];
    const events = eventRows.flatMap((row) => {
      const name = row.dimensionValues?.[0]?.value;
      const count = Number(row.metricValues?.[0]?.value ?? 0);
      return name && FUNNEL_EVENT_NAMES.includes(name) ? [{ name, count }] : [];
    });
    const trafficSources = (sourceResponse.data.rows ?? []).flatMap((row) => {
      const source = safeSource(row.dimensionValues?.[0]?.value);
      return source
        ? [{ source, sessions: Number(row.metricValues?.[0]?.value ?? 0) }]
        : [];
    });
    const landingPages = (landingResponse.data.rows ?? []).flatMap((row) => {
      const path = landingPath(row.dimensionValues?.[0]?.value);
      return path
        ? [{ path, sessions: Number(row.metricValues?.[0]?.value ?? 0) }]
        : [];
    });

    return {
      propertyId: propertyId(),
      activeUsers: summaryValues[0] ?? 0,
      sessions: summaryValues[1] ?? 0,
      screenPageViews: summaryValues[2] ?? 0,
      period: { from, to, timezone: 'GA4 property timezone' },
      lastSuccessfulFetchAt: new Date().toISOString(),
      events,
      trafficSources,
      landingPages,
      clinicFunnel: countByEvent(events, CLINIC_FUNNEL_EVENTS),
      patientFunnel: countByEvent(
        events,
        new Set(FUNNEL_EVENT_NAMES.filter((name) => !CLINIC_FUNNEL_EVENTS.has(name))),
      ),
      purchaseMeasurementStatus: !(
        process.env.NEXT_PUBLIC_GA_ID?.trim() &&
        process.env.GA4_MEASUREMENT_PROTOCOL_API_SECRET?.trim()
      )
        ? 'not_configured'
        : 'awaiting_attribution',
    };
  } catch (error) {
    throw new Ga4ReadError('ga4_data_api', error);
  }
}

export function getGa4ReadProjectId(): string {
  return getGoogleProjectId();
}
