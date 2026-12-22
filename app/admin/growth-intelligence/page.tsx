import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { supabaseAdmin } from '@/lib/supabase/admin';

type Opportunity = {
  id: string;
  country: string;
  language: 'ar' | 'en' | 'mixed';
  audience_type: string;
  query: string;
  intent: string;
  purchase_intent_score: number;
  platform: string;
  source_url: string | null;
  competitors: unknown;
  dentairec_page: string | null;
  visibility_gap: string | null;
  conversion_action: string | null;
  confidence: 'low' | 'medium' | 'high';
  evidence_status: 'verified' | 'partial' | 'theoretical' | 'needs_verification';
  evidence_summary: string | null;
  discovered_at: string;
  last_verified_at: string | null;
};

const COUNTRY_LABELS: Record<string, string> = {
  PS: '??????',
  SA: '????????',
  AE: '????????',
  QA: '???',
  KW: '??????',
  BH: '???????',
  OM: '?????',
};

const audienceLabels: Record<string, string> = {
  clinic_owner: '???? ?????',
  doctor: '????',
  facility_manager: '???? ?????',
  patient: '????',
  other: '????',
};

export default async function GrowthIntelligencePage({
  searchParams,
}: {
  searchParams?: { country?: string; language?: string };
}) {
  const gate = await requirePlatformAdmin();
  if (!gate.ok) redirect('/login?next=/admin/growth-intelligence');

  let opportunities: Opportunity[] = [];
  let tableUnavailable = false;
  let dataError: string | null = null;
  try {
    let query = supabaseAdmin
      .from('growth_search_opportunities')
      .select('*')
      .order('purchase_intent_score', { ascending: false })
      .limit(500);
    if (searchParams?.country) query = query.eq('country', searchParams.country);
    if (searchParams?.language) query = query.eq('language', searchParams.language);
    const { data, error } = await query;
    if (error) {
      tableUnavailable = true;
      dataError = error.message;
    } else {
      opportunities = (data ?? []) as Opportunity[];
    }
  } catch (error) {
    tableUnavailable = true;
    dataError = error instanceof Error ? error.message : '???? ?????? ??? ?????? ?????';
  }

  const countries = Array.from(new Set(opportunities.map((item) => item.country)));
  const evidenceCounts = opportunities.reduce<Record<string, number>>((acc, item) => {
    acc[item.evidence_status] = (acc[item.evidence_status] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div dir="rtl" className="space-y-6">
      <section className="rounded-[2rem] border border-amber-500/20 bg-slate-900/60 p-6 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-300">Growth Intelligence</p>
        <h1 className="mt-2 text-2xl font-bold text-white">???? ????? ?????????</h1>
        <p className="mt-2 max-w-3xl text-sm leading-7 text-slate-400">
          ??? ??? ????? ????????? ???? ?????? ?? ?????? ????? ??????? ?????????? ???????? ???? ???? ?? ????? ??? ????????.
        </p>
      </section>

      {tableUnavailable ? (
        <section className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-sm text-amber-100">
          ???? ?????? ????? ??? ????? ??? ?? ????? ???????? ???????. ?? ???? ?????? ??????? ?????.
          {dataError ? <span className="mt-2 block text-xs text-amber-200/70">{dataError}</span> : null}
        </section>
      ) : null}

      <section className="grid gap-3 md:grid-cols-3">
        <article className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4">
          <p className="font-bold text-emerald-200">?????? ????? ??????</p>
          <p className="mt-2 text-xs leading-6 text-slate-400">?? ?????? ?? ???? ?? ????? ??? ???? ?? ???? ???? ????? ?????.</p>
        </article>
        <article className="rounded-2xl border border-cyan-500/20 bg-cyan-500/5 p-4">
          <p className="font-bold text-cyan-200">?????? ?? ???? ?????</p>
          <p className="mt-2 text-xs leading-6 text-slate-400">??????? ?????? ?? ????? ???? ?????? ???????? ?? ??? ???? ????? ?? ??? ???.</p>
        </article>
        <article className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-4">
          <p className="font-bold text-amber-200">?? ??? ?????? ???</p>
          <p className="mt-2 text-xs leading-6 text-slate-400">??? ????? ?? ????? ????? Search Console ?? ????? ???? ???????.</p>
        </article>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ['?????', opportunities.length, '???? ???'],
          ['????? ???????', countries.length, '???'],
          ['????? ????', evidenceCounts.verified ?? 0, '????'],
          ['????? ??????', evidenceCounts.needs_verification ?? 0, '????'],
        ].map(([title, value, hint]) => (
          <article key={String(title)} className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
            <p className="text-sm text-slate-400">{title}</p>
            <p className="mt-2 text-3xl font-black text-white">{value}</p>
            <p className="mt-1 text-xs text-slate-500">{hint}</p>
          </article>
        ))}
      </section>

      <section className="rounded-[2rem] border border-slate-800 bg-slate-900/50 p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white">??? ??? ??????</h2>
            <p className="mt-1 text-xs text-slate-500">??????? ?????? ?????? ????????? ???? ????? ?????.</p>
          </div>
          <form method="get" className="flex flex-wrap gap-2">
            <select name="country" defaultValue={searchParams?.country ?? ''} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white">
              <option value="">?? ?????</option>
              {Object.entries(COUNTRY_LABELS).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
            <select name="language" defaultValue={searchParams?.language ?? ''} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white">
              <option value="">?? ??????</option>
              <option value="ar">???????</option>
              <option value="en">??????????</option>
              <option value="mixed">?????</option>
            </select>
            <button type="submit" className="rounded-xl border border-amber-400/40 px-4 py-2 text-sm text-amber-200">?????</button>
          </form>
        </div>

        {opportunities.length === 0 ? (
          <p className="mt-6 rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-500">
            ?? ???? ??? ????? ???.
          </p>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[980px] text-right text-sm">
              <thead className="text-xs text-slate-500">
                <tr className="border-b border-slate-800">
                  <th className="px-3 py-3">?????????</th>
                  <th className="px-3 py-3">????? / ?????</th>
                  <th className="px-3 py-3">???????</th>
                  <th className="px-3 py-3">??? ?????</th>
                  <th className="px-3 py-3">?????? ??????</th>
                  <th className="px-3 py-3">?????? ????????</th>
                  <th className="px-3 py-3">???????</th>
                </tr>
              </thead>
              <tbody>
                {opportunities.map((item) => (
                  <tr key={item.id} className="border-b border-slate-800/70 align-top">
                    <td className="px-3 py-4">
                      <p className="font-semibold text-white">{item.query}</p>
                      <p className="mt-1 text-xs text-slate-500">{item.intent}</p>
                    </td>
                    <td className="px-3 py-4 text-slate-300">
                      {COUNTRY_LABELS[item.country] ?? item.country} ? {item.language}
                      <p className="mt-1 text-xs text-slate-500">{item.platform}</p>
                    </td>
                    <td className="px-3 py-4 text-slate-300">{audienceLabels[item.audience_type] ?? item.audience_type}</td>
                    <td className="px-3 py-4"><span className="font-bold text-amber-300">{item.purchase_intent_score}%</span></td>
                    <td className="px-3 py-4">
                      {item.source_url ? <a href={item.source_url} target="_blank" rel="noreferrer" className="text-cyan-300 underline">??????</a> : <span className="text-slate-500">??? ????</span>}
                      <p className="mt-1 text-xs text-slate-500">{item.confidence} ? {item.evidence_status}</p>
                    </td>
                    <td className="px-3 py-4">
                      {item.dentairec_page ? <Link href={item.dentairec_page} className="text-cyan-300 underline">{item.dentairec_page}</Link> : '?'}
                    </td>
                    <td className="px-3 py-4 text-slate-300">{item.conversion_action ?? '?'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="font-bold text-white">???? ??????? ??????</h2>
          <p className="mt-2 text-sm leading-7 text-slate-400">
            Google: ?????? SERP ????? ????????. ChatGPT ?Gemini: ??????? ????? ?????? ?????? ?? ??????? API/????? ????? ??? ?????? ???? Dentairec ??????.
          </p>
        </article>
        <article className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="font-bold text-white">???? ???????</h2>
          <p className="mt-2 text-sm leading-7 text-slate-400">
            ????? ?????? ? ??? ???/????? ? ????? ? ?????? ?????. ???? ??????? ???UTM ????? ??? ??? ??????? ???????? ?? ??? ?????? ???? ?????.
          </p>
        </article>
      </section>
    </div>
  );
}
