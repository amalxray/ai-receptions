'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

type SearchConsoleStatus = {
  configured: boolean;
  connected?: boolean;
  email?: string | null;
  connected_at?: string | null;
  missing_settings?: string[];
};

type SearchConsoleSummary = {
  property: string;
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

export default function SeoAdminPage() {
  const [status, setStatus] = useState<SearchConsoleStatus | null>(null);
  const [summary, setSummary] = useState<SearchConsoleSummary | null>(null);
  const [ga4, setGa4] = useState<{ propertyId: string; activeUsers: number; sessions: number; screenPageViews: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const today = new Date().toISOString().slice(0, 10);
    const monthAgo = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    Promise.all([
      fetch('/api/admin/seo/search-console/oauth/status').then((response) => response.json()),
      fetch(`/api/admin/seo/search-console?from=${monthAgo}&to=${today}&limit=25`).then(async (response) => ({
        ok: response.ok,
        body: await response.json(),
      })),
      fetch(`/api/admin/analytics/ga4?from=${monthAgo}&to=${today}`).then(async (response) => ({
        ok: response.ok,
        body: await response.json(),
      })),
    ]).then(([statusBody, searchResponse, ga4Response]) => {
      if (cancelled) return;
      setStatus(statusBody);
      if (searchResponse.ok) setSummary(searchResponse.body.data);
      if (ga4Response.ok) setGa4(ga4Response.body.data);
      if (!searchResponse.ok || !ga4Response.ok) {
        setError(searchResponse.ok
          ? ga4Response.body.error ?? 'تعذر تحميل GA4'
          : searchResponse.body.message
            ?? searchResponse.body.error
            ?? 'تعذر تحميل Search Console');
      }
    }).catch((reason) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : 'تعذر تحميل بيانات SEO');
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-6">
      <div className="rounded-[2rem] border border-slate-800 bg-slate-900/60 p-6">
        <h1 className="text-2xl font-bold text-white">تكامل بحث Google</h1>
        <p className="mt-2 text-sm text-slate-400">قراءة Dentairec من Search Console وGA4 فقط.</p>
        <div className="mt-5">
          {status?.configured && status.connected ? (
            <span className="inline-flex rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2 text-sm text-emerald-200">
              متصل بـ {status.email ?? 'حساب المالك'}
            </span>
          ) : (
            <Link
              href="/api/admin/seo/search-console/oauth/connect"
              className="inline-flex rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950"
            >
              تفويض حساب المالك
            </Link>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {ga4 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Metric title="المستخدمون النشطون" value={ga4.activeUsers} />
          <Metric title="الجلسات" value={ga4.sessions} />
          <Metric title="مشاهدات الصفحات" value={ga4.screenPageViews} />
        </div>
      )}

      {summary && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <Metric title="النقرات" value={summary.totals.clicks} />
            <Metric title="الظهور" value={summary.totals.impressions} />
            <Metric title="CTR" value={(summary.totals.ctr * 100).toFixed(2) + '%'} />
            <Metric title="متوسط الموضع" value={summary.totals.position.toFixed(1)} />
          </div>

          <DataTable
            title="أكثر عبارات البحث"
            headers={['العبارة', 'النقرات', 'الظهور', 'CTR', 'الموضع']}
            rows={summary.queries.map((row) => [
              row.query,
              String(row.clicks),
              String(row.impressions),
              (row.ctr * 100).toFixed(2) + '%',
              row.position.toFixed(1),
            ])}
          />

          <DataTable
            title="أكثر الصفحات ظهوراً"
            headers={['الصفحة', 'النقرات', 'الظهور', 'CTR', 'الموضع']}
            rows={summary.pages.map((row) => [
              row.page,
              String(row.clicks),
              String(row.impressions),
              (row.ctr * 100).toFixed(2) + '%',
              row.position.toFixed(1),
            ])}
          />
        </>
      )}
    </div>
  );
}

function Metric({ title, value }: { title: string; value: number | string }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <p className="text-sm text-slate-400">{title}</p>
      <p className="mt-2 text-2xl font-bold text-white tabular-nums">{value}</p>
    </div>
  );
}

function DataTable({ title, headers, rows }: { title: string; headers: string[]; rows: string[][] }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
      <h2 className="border-b border-slate-800 px-5 py-4 text-sm font-bold text-white">{title}</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-right text-sm">
          <thead className="text-xs text-slate-400">
            <tr>{headers.map((header) => <th key={header} className="px-4 py-3 font-medium">{header}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {rows.map((row, index) => (
              <tr key={index} className="text-slate-200">
                {row.map((cell, cellIndex) => <td key={cellIndex} className="px-4 py-3">{cell}</td>)}
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td className="px-4 py-6 text-slate-500" colSpan={headers.length}>لا توجد بيانات للفترة المحددة.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
