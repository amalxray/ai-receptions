'use client';

import { FormEvent, useState } from 'react';

type SingleQuestion = { key: string; title: string; options: string[] };

const singleQuestions: SingleQuestion[] = [
  { key: 'usage', title: 'هل سبق لكم استخدام تقنية Surgical Guides في عمليات زراعة الأسنان؟', options: ['أستخدمها بشكل منتظم.', 'استخدمتها في حالات محددة.', 'أعرفها ولم يسبق لي استخدامها.', 'ليست ضمن الخدمات التي أقدمها حاليًا.'] },
  { key: 'planning', title: 'كيف تتعاملون حاليًا مع احتياجات التخطيط والتصميم الجراحي للزرعات؟', options: ['أقوم بالتخطيط بنفسي.', 'أتعاون مع جهة متخصصة.', 'يتم تحويل هذه المرحلة إلى مختبر أو مركز متخصص.', 'لا أستخدم الأدلة الجراحية حاليًا.'] },
  { key: 'cooperation', title: 'في حال توفير الخدمة في مركز أمل، ما نوع التعاون الذي تفضلونه؟', options: ['التصوير والتخطيط والتصميم والتصنيع بشكل متكامل.', 'التصميم والتصنيع اعتمادًا على الملفات المرسلة من العيادة.', 'التصوير والتخطيط الرقمي فقط.', 'حسب طبيعة كل حالة.'] },
  { key: 'adoption', title: 'ما مدى احتمالية اعتمادكم على هذه الخدمة في عياداتكم إذا توفرت بمستوى احترافي؟', options: ['سأعتمد عليها بشكل متكرر.', 'سأستخدمها في الحالات المناسبة.', 'قد أستخدمها حسب طبيعة الحالة.', 'لا أتوقع الحاجة إليها حاليًا.'] },
  { key: 'monthly_cases', title: 'ما معدل الحالات التي تتوقعون الاستفادة فيها من هذه الخدمة؟', options: ['حالة أو حالتان شهريًا.', '3–5 حالات شهريًا.', '6–10 حالات شهريًا.', 'أكثر من 10 حالات.', 'حسب الإحالات والحالات المتوفرة.'] },
];

const multiQuestions: SingleQuestion[] = [
  { key: 'value_cases', title: 'ما الحالات التي ترون أن هذه التقنية تضيف قيمة حقيقية عند التعامل معها؟', options: ['زراعة سن واحد.', 'زراعة عدة أسنان.', 'زراعة الفك الكامل (Full Arch).', 'الحالات المعقدة أو القريبة من التراكيب التشريحية الحساسة.', 'جميع الحالات المناسبة للزراعة.'] },
  { key: 'specifications', title: 'ما أهم المواصفات التي تتوقعون توفرها في الدليل الجراحي؟', options: ['الدقة في تحديد موقع واتجاه وعمق الزرعة.', 'التوافق مع نظام الزراعة المستخدم.', 'جودة المواد والتصنيع.', 'سهولة الاستخدام أثناء الجراحة.', 'إمكانية مراجعة واعتماد التصميم قبل التصنيع.'] },
];

const initialAnswers = {
  usage: '', value_cases: [] as string[], planning: '', cooperation: '', specifications: [] as string[], adoption: '', monthly_cases: '', delivery_notes: '', suggestions: '',
};

export default function SurgicalGuidesSurveyPage() {
  const [doctorName, setDoctorName] = useState('');
  const [answers, setAnswers] = useState(initialAnswers);
  const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');

  function setSingle(key: string, value: string) {
    setAnswers((current) => ({ ...current, [key]: value }));
  }

  function toggleMulti(key: 'value_cases' | 'specifications', value: string) {
    setAnswers((current) => {
      const values = current[key];
      return { ...current, [key]: values.includes(value) ? values.filter((item) => item !== value) : [...values, value] };
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus('submitting');
    const response = await fetch('/api/public/surveys/surgical-guides', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doctor_name: doctorName, answers }) });
    setStatus(response.ok ? 'success' : 'error');
    if (response.ok) setAnswers(initialAnswers);
  }

  if (status === 'success') return <main dir="rtl" className="min-h-screen bg-slate-950 px-4 py-16 text-slate-100"><section className="mx-auto max-w-2xl rounded-[2rem] border border-emerald-400/20 bg-slate-900/90 p-10 text-center shadow-2xl"><div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-400/15 text-3xl text-emerald-300">✓</div><h1 className="text-3xl font-bold">شكراً لرأيك!</h1><p className="mt-4 text-lg text-slate-300">سنوافيكم عند إطلاق الخدمة.</p></section></main>;

  return <main dir="rtl" className="min-h-screen bg-[radial-gradient(circle_at_top_right,#164e63,transparent_32%),linear-gradient(180deg,#020617,#0f172a)] px-4 py-8 text-slate-100 sm:py-14"><div className="mx-auto max-w-3xl"><header className="mb-8 text-center"><div className="mb-4 inline-flex rounded-full border border-cyan-300/20 bg-cyan-300/10 px-4 py-2 text-sm text-cyan-200">مركز أمل لتصوير الأسنان والفكين</div><h1 className="text-3xl font-black tracking-tight sm:text-5xl">استطلاع رأي الأطباء</h1><p className="mx-auto mt-4 max-w-2xl text-base leading-8 text-slate-300">نستطلع آراءكم حول إطلاق خدمة الأدلة الجراحية الرقمية (Surgical Guides) بمستوى احترافي يلائم عيادات الأسنان.</p></header><form onSubmit={submit} className="space-y-5"><section className="rounded-3xl border border-white/10 bg-white/[0.06] p-6 shadow-xl backdrop-blur sm:p-8"><label className="block text-sm font-bold text-slate-200" htmlFor="doctor-name">الاسم الكامل للطبيب <span className="text-rose-300">*</span></label><input id="doctor-name" required value={doctorName} onChange={(event) => setDoctorName(event.target.value)} className="mt-3 w-full rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-3 text-right outline-none transition focus:border-cyan-300" placeholder="اكتبوا الاسم الكامل" /></section>{multiQuestions.map((question) => <fieldset key={question.key} className="rounded-3xl border border-white/10 bg-white/[0.06] p-6 shadow-xl backdrop-blur sm:p-8"><legend className="max-w-full text-lg font-bold leading-8 text-white">{question.title}</legend><div className="mt-5 grid gap-3">{question.options.map((option) => <label key={option} className="flex cursor-pointer items-start gap-3 rounded-2xl border border-white/10 bg-slate-950/30 p-4 transition hover:border-cyan-300/50"><input type="checkbox" checked={answers[question.key as 'value_cases' | 'specifications'].includes(option)} onChange={() => toggleMulti(question.key as 'value_cases' | 'specifications', option)} className="mt-1 h-5 w-5 accent-cyan-400" /><span className="leading-7 text-slate-200">{option}</span></label>)}</div></fieldset>)}{singleQuestions.map((question) => <fieldset key={question.key} className="rounded-3xl border border-white/10 bg-white/[0.06] p-6 shadow-xl backdrop-blur sm:p-8"><legend className="max-w-full text-lg font-bold leading-8 text-white">{question.title}</legend><div className="mt-5 grid gap-3">{question.options.map((option) => <label key={option} className="flex cursor-pointer items-start gap-3 rounded-2xl border border-white/10 bg-slate-950/30 p-4 transition hover:border-cyan-300/50"><input required type="radio" name={question.key} value={option} checked={answers[question.key as keyof typeof answers] === option} onChange={() => setSingle(question.key, option)} className="mt-1 h-5 w-5 accent-cyan-400" /><span className="leading-7 text-slate-200">{option}</span></label>)}</div></fieldset>)}<section className="rounded-3xl border border-white/10 bg-white/[0.06] p-6 shadow-xl backdrop-blur sm:p-8"><label className="block text-lg font-bold" htmlFor="delivery-notes">من واقع خبرتكم، ما الطريقة الأنسب لتقديم هذه الخدمة بما يتناسب مع طبيعة العمل في عيادات الأسنان؟ وما العوامل التي تجعلها خيارًا عمليًا يمكن الاعتماد عليه؟</label><textarea id="delivery-notes" required rows={5} value={answers.delivery_notes} onChange={(event) => setAnswers((current) => ({ ...current, delivery_notes: event.target.value }))} className="mt-4 w-full rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-3 leading-7 outline-none focus:border-cyan-300" /></section><section className="rounded-3xl border border-white/10 bg-white/[0.06] p-6 shadow-xl backdrop-blur sm:p-8"><label className="block text-lg font-bold" htmlFor="suggestions">هل لديكم تجربة سابقة أو ملاحظات أو اقتراحات ترون أنها قد تساعد مركز أمل في تقديم هذه الخدمة بالشكل الذي يلبي تطلعاتكم؟</label><textarea id="suggestions" required rows={5} value={answers.suggestions} onChange={(event) => setAnswers((current) => ({ ...current, suggestions: event.target.value }))} className="mt-4 w-full rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-3 leading-7 outline-none focus:border-cyan-300" /></section>{status === 'error' && <p className="rounded-2xl border border-rose-300/20 bg-rose-300/10 p-4 text-rose-100">تعذر حفظ الإجابة. يرجى المحاولة مرة أخرى.</p>}<button type="submit" disabled={status === 'submitting'} className="w-full rounded-2xl bg-cyan-400 px-6 py-4 text-lg font-black text-slate-950 shadow-lg shadow-cyan-950/40 transition hover:bg-cyan-300 disabled:cursor-wait disabled:opacity-60">{status === 'submitting' ? 'جارٍ الحفظ…' : 'إرسال الاستطلاع'}</button></form></div></main>;
}
