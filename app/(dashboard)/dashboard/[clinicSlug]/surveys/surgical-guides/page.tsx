import { notFound } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { SurveyTable, type SurveyResponse } from './SurveyTable';

export const dynamic = 'force-dynamic';

export default async function SurgicalGuidesSurveyDashboard({ params }: { params: { clinicSlug: string } }) {
  if (params.clinicSlug !== 'amal-x-ray-center') notFound();

  const { data: responses, error } = await createSupabaseServerClient()
    .from('survey_responses')
    .select('id, doctor_name, answers, submitted_at')
    .eq('survey_slug', 'surgical-guides')
    .order('submitted_at', { ascending: false })
    .limit(500);

  if (error) throw new Error(error.message);

  const list = (responses ?? []) as SurveyResponse[];
  const interested = list.filter((r) => {
    return (
      r.answers.usage === 'أستخدمها بشكل منتظم.' ||
      r.answers.usage === 'استخدمتها في حالات محددة.' ||
      r.answers.adoption === 'سأعتمد عليها بشكل متكرر.' ||
      r.answers.adoption === 'سأستخدمها في الحالات المناسبة.'
    );
  }).length;
  const notInterested = list.length - interested;

  return (
    <main dir="rtl" className="space-y-6">
      <header>
        <p className="text-sm font-semibold text-cyan-300">مركز أمل لتصوير الأسنان والفكين</p>
        <h1 className="mt-2 text-3xl font-black text-white">استطلاع الأطباء · Surgical Guides</h1>
        <p className="mt-2 text-slate-400">{list.length} إجابة محفوظة</p>
      </header>

      <section className="grid gap-4 sm:grid-cols-3 text-slate-300">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-500 uppercase tracking-wider">إجمالي الإجابات</p>
          <p className="text-2xl font-bold text-white">{list.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-500 uppercase tracking-wider">أطباء مهتمون</p>
          <p className="text-2xl font-bold text-emerald-400">{interested}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-500 uppercase tracking-wider">أطباء غير مهتمين</p>
          <p className="text-2xl font-bold text-rose-400">{notInterested}</p>
        </div>
      </section>

      <SurveyTable responses={list} />
      {list.length === 0 && <p className="p-8 text-center text-slate-400">لا توجد إجابات بعد.</p>}
    </main>
  );
}
