export type DateRange = {
  from: string;
  to: string;
};

export type Period = DateRange;

export type KpiUnit = 'count' | 'percent' | 'currency' | 'tokens';

export type KPI = {
  key: string;
  label: string;
  value: number | null;
  unit: KpiUnit;
  source: string;
  previousValue?: number | null;
  changePercent?: number | null;
};

export type KpiSection = {
  key: string;
  label: string;
  kpis: KPI[];
};

export type AnalyticsReport = {
  generatedAt: string;
  period: Period;
  previousPeriod: Period;
  sections: KpiSection[];
  warnings?: string[];
};

export function percentageChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

export function withComparison(
  kpi: Omit<KPI, 'previousValue' | 'changePercent'>,
  previousValue: number | null,
): KPI {
  return {
    ...kpi,
    previousValue,
    changePercent: percentageChange(kpi.value, previousValue),
  };
}
