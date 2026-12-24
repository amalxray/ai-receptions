import { notFound } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';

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

  return <main dir="rtl" className="space-y-6"><header><p className="text-sm font-semibold text-cyan-300">مركز أمل لتصوير الأسنان والفكين</p><h1 className="mt-2 text-3xl font-black text-white">استطلاع الأطباء · Surgical Guides</h1><p className="mt-2 text-slate-400">{responses?.length ?? 0} إجابة محفوظة</p></header><section className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/80 shadow-xl"><div className="overflow-x-auto"><table className="min-w-full text-right text-sm"><thead className="border-b border-slate-800 bg-slate-950/60 text-slate-300"><tr><th className="px-5 py-4">الطبيب</th><th className="px-5 py-4">الاهتمام بالخدمة</th><th className="px-5 py-4">عدد الحالات المتوقع</th><th className="px-5 py-4">تاريخ الإرسال</th></tr></thead><tbody className="divide-y divide-slate-800">{(responses ?? []).map((response) => { const answers = response.answers as { adoption?: string; monthly_cases?: string }; return <tr key={response.id} className="text-slate-200"><td className="px-5 py-4 font-semibold">{response.doctor_name}</td><td className="px-5 py-4">{answers?.adoption || '—'}</td><td className="px-5 py-4">{answers?.monthly_cases || '—'}</td><td className="px-5 py-4 text-slate-400">{new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(response.submitted_at))}</td></tr>; })}</tbody></table></div>{responses?.length === 0 && <p className="p-8 text-center text-slate-400">لا توجد إجابات بعد.</p>}</section></main>;
}
