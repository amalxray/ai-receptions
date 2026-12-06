import { getPlatformKpis } from './platformKpis';
import { getProspectingKpis } from './prospectingKpis';
import { getUsageKpis } from './usageKpis';
import { type AnalyticsReport, type DateRange, type KpiSection, type Period } from './types';

export function previousPeriod(period: Period): Period {
  const from = new Date(period.from).getTime();
  const to = new Date(period.to).getTime();
  const duration = to - from;
  return {
    from: new Date(from - duration).toISOString(),
    to: new Date(from).toISOString(),
  };
}

export async function buildAnalyticsReport(period: DateRange): Promise<AnalyticsReport> {
  const previous = previousPeriod(period);
  const [platform, prospecting, usage] = await Promise.all([
    getPlatformKpis(period, previous),
    getProspectingKpis(period, previous),
    getUsageKpis(period, previous),
  ]);

  const sections: KpiSection[] = [
    { key: 'platform', label: 'Platform', kpis: Object.values(platform) },
    { key: 'prospecting', label: 'Prospecting', kpis: Object.values(prospecting) },
    { key: 'usage', label: 'Usage', kpis: Object.values(usage) },
  ];

  return {
    generatedAt: new Date().toISOString(),
    period,
    previousPeriod: previous,
    sections,
  };
}
