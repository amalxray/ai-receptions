import { google } from 'googleapis';
import { getSearchConsoleOAuthClient } from '@/lib/services/googleSearchConsoleOAuth';

const PROPERTY_URL = 'https://www.dentairec.com/';
const MAX_DATE_RANGE_DAYS = 366;

export type SearchConsoleSummary = {
  property: string;
  startDate: string;
  endDate: string;
  totals: {
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
  };
  queries: Array<{ query: string; clicks: number; impressions: number; ctr: number; position: number }>;
  pages: Array<{ page: string; clicks: number; impressions: number; ctr: number; position: number }>;
  daily: Array<{ date: string; clicks: number; impressions: number; ctr: number; position: number }>;
};

function numberValue(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export type SearchConsoleReadErrorDetails = {
  code: string;
  status: number | null;
  reason: string | null;
};

export class SearchConsoleReadError extends Error {
  readonly status: number | null;
  readonly reason: string | null;
  readonly code: string;

  constructor(details: SearchConsoleReadErrorDetails) {
    super(details.code);
    this.name = 'SearchConsoleReadError';
    this.code = details.code;
    this.status = details.status;
    this.reason = details.reason;
  }
}

function googleReadError(error: unknown): SearchConsoleReadErrorDetails {
  if (!error || typeof error !== 'object') {
    return { code: 'SEARCH_CONSOLE_GOOGLE_API_ERROR', status: null, reason: null };
  }
  const candidate = error as {
    code?: number | string;
    status?: number;
    response?: {
      status?: number;
      data?: {
        error?: {
          code?: number;
          message?: string;
          status?: string;
          details?: Array<{ reason?: string }>;
        };
      };
    };
  };
  const responseStatus = candidate.response?.status ?? candidate.status
    ?? (typeof candidate.code === 'number' ? candidate.code : null);
  const googleError = candidate.response?.data?.error;
  const reason = googleError?.details?.find((detail) => detail.reason)?.reason
    ?? googleError?.status
    ?? null;
  return {
    code: 'SEARCH_CONSOLE_GOOGLE_API_ERROR',
    status: responseStatus,
    reason,
  };
}

export function validateSearchConsoleDateRange(startDate: string, endDate: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    throw new Error('INVALID_DATE_RANGE');
  }
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    throw new Error('INVALID_DATE_RANGE');
  }
  const days = Math.floor((end - start) / 86_400_000) + 1;
  if (days > MAX_DATE_RANGE_DAYS) {
    throw new Error('DATE_RANGE_TOO_LARGE');
  }
}

export async function getSearchConsoleSummary(
  startDate: string,
  endDate: string,
  rowLimit = 25,
): Promise<SearchConsoleSummary> {
  validateSearchConsoleDateRange(startDate, endDate);
  const limit = Math.max(1, Math.min(250, Math.trunc(rowLimit)));
  const auth = await getSearchConsoleOAuthClient();
  if (!auth) throw new Error('SEARCH_CONSOLE_OAUTH_NOT_CONNECTED');
  const webmasters = google.webmasters({ version: 'v3', auth });

  let queryResponse;
  let pageResponse;
  let dailyResponse;
  try {
    [queryResponse, pageResponse, dailyResponse] = await Promise.all([
      webmasters.searchanalytics.query({
        siteUrl: PROPERTY_URL,
        requestBody: {
          startDate,
          endDate,
          dimensions: ['query'],
          rowLimit: limit,
        },
      }),
      webmasters.searchanalytics.query({
        siteUrl: PROPERTY_URL,
        requestBody: {
          startDate,
          endDate,
          dimensions: ['page'],
          rowLimit: limit,
        },
      }),
      webmasters.searchanalytics.query({
        siteUrl: PROPERTY_URL,
        requestBody: {
          startDate,
          endDate,
          dimensions: ['date'],
          rowLimit: 366,
        },
      }),
    ]);
  } catch (error) {
    throw new SearchConsoleReadError(googleReadError(error));
  }

  const queryRows = queryResponse.data.rows ?? [];
  const pageRows = pageResponse.data.rows ?? [];
  const dailyRows = dailyResponse.data.rows ?? [];

  const queries = queryRows.map((row) => ({
    query: row.keys?.[0] ?? '',
    clicks: numberValue(row.clicks),
    impressions: numberValue(row.impressions),
    ctr: numberValue(row.ctr),
    position: numberValue(row.position),
  }));

  const pages = pageRows.map((row) => ({
    page: row.keys?.[0] ?? '',
    clicks: numberValue(row.clicks),
    impressions: numberValue(row.impressions),
    ctr: numberValue(row.ctr),
    position: numberValue(row.position),
  }));

  const daily = dailyRows.map((row) => ({
    date: row.keys?.[0] ?? '',
    clicks: numberValue(row.clicks),
    impressions: numberValue(row.impressions),
    ctr: numberValue(row.ctr),
    position: numberValue(row.position),
  }));

  const totals = daily.reduce(
    (acc, row) => {
      acc.clicks += row.clicks;
      acc.impressions += row.impressions;
      return acc;
    },
    { clicks: 0, impressions: 0 },
  );

  return {
    property: PROPERTY_URL,
    startDate,
    endDate,
    totals: {
      ...totals,
      ctr: totals.impressions ? totals.clicks / totals.impressions : 0,
      position: daily.length
        ? daily.reduce((sum, row) => sum + row.position, 0) / daily.length
        : 0,
    },
    queries,
    pages,
    daily,
  };
}
