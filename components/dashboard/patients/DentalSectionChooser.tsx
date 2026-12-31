'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { Activity, ArrowRight, ClipboardList, Sparkles, Stethoscope } from 'lucide-react';

type DentalSection = 'plan' | 'session' | 'tracking';

export default function DentalSectionChooser({ onSelect }: { onSelect: (section: DentalSection) => void }) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
      transition={{ duration: reduceMotion ? 0 : 0.22 }}
      className="grid gap-4 md:grid-cols-3"
    >
      {[
        {
          key: 'plan' as const,
          title: 'خطة العلاج والأسنان',
          subtitle: 'ماذا يحتاج المريض؟',
          detail: 'مخطط FDI، الإجراءات المقترحة، الإصدارات والموافقات.',
          icon: ClipboardList,
          palette: 'from-sky-50 via-white to-cyan-50/80 border-sky-200/80 text-sky-950',
          highlight: 'from-sky-200/35 via-white/0 to-blue-100/25',
          iconStyle: 'bg-sky-100 text-sky-700 group-hover:bg-sky-200 group-hover:text-sky-900',
          titleStyle: 'group-hover:text-sky-800',
          glow: 'ring-sky-200/55 shadow-[0_10px_28px_-18px_rgba(14,165,233,0.32)] hover:border-sky-300 hover:ring-2 hover:ring-sky-300/75 hover:shadow-[0_18px_38px_-16px_rgba(14,165,233,0.38)]',
        },
        {
          key: 'session' as const,
          title: 'تسجيل جلسة علاجية',
          subtitle: 'ماذا فعل الطبيب؟',
          detail: 'توثيق مختصر لما نُفّذ فعلياً، منفصل عن الخطة.',
          icon: Stethoscope,
          palette: 'from-teal-50/90 via-white to-cyan-50/90 border-teal-200/80 text-teal-950',
          highlight: 'from-teal-200/35 via-white/0 to-cyan-100/30',
          iconStyle: 'bg-teal-100 text-teal-700 group-hover:bg-teal-200 group-hover:text-teal-900',
          titleStyle: 'group-hover:text-teal-800',
          glow: 'ring-teal-200/55 shadow-[0_10px_28px_-18px_rgba(13,148,136,0.3)] hover:border-teal-300 hover:ring-2 hover:ring-teal-300/75 hover:shadow-[0_18px_38px_-16px_rgba(13,148,136,0.36)]',
        },
        {
          key: 'tracking' as const,
          title: 'متابعة العلاج والسجل',
          subtitle: 'إلى أين وصل العلاج؟',
          detail: 'التقدم، المسودات، الجلسات المعتمدة والتصحيحات الموثقة.',
          icon: Activity,
          palette: 'from-violet-50/90 via-white to-purple-50/80 border-violet-200/80 text-violet-950',
          highlight: 'from-violet-200/35 via-white/0 to-purple-100/25',
          iconStyle: 'bg-violet-100 text-violet-700 group-hover:bg-violet-200 group-hover:text-violet-900',
          titleStyle: 'group-hover:text-violet-800',
          glow: 'ring-violet-200/55 shadow-[0_10px_28px_-18px_rgba(139,92,246,0.3)] hover:border-violet-300 hover:ring-2 hover:ring-violet-300/75 hover:shadow-[0_18px_38px_-16px_rgba(139,92,246,0.36)]',
        },
      ].map((card, index) => {
        const Icon = card.icon;
        return (
          <motion.button
            key={card.key}
            type="button"
            onClick={() => onSelect(card.key)}
            initial={reduceMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.24, delay: reduceMotion ? 0 : index * 0.06 }}
            whileHover={reduceMotion ? undefined : { y: -4, scale: 1.006 }}
            whileTap={reduceMotion ? undefined : { scale: 0.985 }}
            className={`group relative min-h-56 overflow-hidden rounded-3xl border bg-gradient-to-br p-5 text-right ring-1 transition-all duration-300 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-offset-2 motion-reduce:transform-none motion-reduce:transition-none ${card.palette} ${card.glow}`}
          >
            <span aria-hidden="true" className={`pointer-events-none absolute inset-0 rounded-3xl bg-gradient-to-br opacity-60 transition-opacity duration-300 group-hover:opacity-100 motion-reduce:transition-none ${card.highlight}`} />
            <span className="relative flex h-full min-h-48 flex-col">
              <span className="flex items-start justify-between gap-3">
                <span className={`grid h-14 w-14 place-items-center rounded-2xl shadow-sm transition-all duration-300 group-hover:rotate-[-4deg] group-hover:scale-110 group-hover:shadow-md motion-reduce:transform-none motion-reduce:transition-none ${card.iconStyle}`}>
                  <Icon size={26} strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="rounded-full border border-white/80 bg-white/75 px-3 py-1 text-[11px] font-semibold text-slate-600 shadow-sm">القسم {index + 1}</span>
              </span>
              <span className={`mt-5 text-lg font-extrabold tracking-tight transition-colors duration-300 motion-reduce:transition-none ${card.titleStyle}`}>{card.title}</span>
              <span className="mt-1 text-sm font-bold text-slate-700">{card.subtitle}</span>
              <span className="mt-2 text-xs leading-5 text-slate-600">{card.detail}</span>
              <span className="mt-auto flex items-center gap-2 pt-4 text-xs font-bold text-slate-700">
                <span>افتح القسم</span><ArrowRight size={15} className="transition-transform group-hover:-translate-x-1 motion-reduce:transform-none motion-reduce:transition-none" aria-hidden="true" />
              </span>
            </span>
          </motion.button>
        );
      })}
      <p className="flex items-center gap-2 text-xs text-slate-500 md:col-span-3">
        <Sparkles size={15} className="text-indigo-500" aria-hidden="true" />
        تبقى خطة العلاج منفصلة عن التنفيذ السريري؛ التقدم هنا مستمد من الجلسات المعتمدة فقط.
      </p>
    </motion.div>
  );
}
