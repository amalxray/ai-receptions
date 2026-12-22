'use client';

import Link from 'next/link';
import { BlurFade } from '@/components/ui/blur-fade';
import { Bot, CalendarCheck, FolderOpen, Bell, type LucideIcon } from 'lucide-react';

type Capability = {
  Icon: LucideIcon;
  title: string;
  description: string;
};

const CAPABILITIES: Capability[] = [
  {
    Icon: Bot,
    title: 'مساعد المحادثة',
    description: 'يجيب عن الاستفسارات باستخدام معلومات العيادة التي تنشرها.',
  },
  {
    Icon: CalendarCheck,
    title: 'طلبات المواعيد',
    description: 'يعرض مسار الحجز بحسب الخدمات والجدول وسياسات العيادة.',
  },
  {
    Icon: FolderOpen,
    title: 'ملفات المرضى',
    description: 'تنظيم معلومات المريض والملفات الطبية، بما فيها ملفات DICOM التي يرفعها الفريق.',
  },
  {
    Icon: Bell,
    title: 'التذكيرات والتكاملات',
    description: 'تُفعّل القنوات والتذكيرات المتاحة من إعدادات العيادة والتكاملات المرتبطة بها.',
  },
];

export default function ResultsSection() {
  return (
    <section id="results" className="relative overflow-hidden bg-slate-950 py-24 text-white">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute left-[18%] top-[20%] h-72 w-72 rounded-full bg-blue-500/15 blur-[120px]" />
        <div className="absolute bottom-[10%] right-[18%] h-72 w-72 rounded-full bg-violet-600/20 blur-[120px]" />
      </div>
      <div className="relative mx-auto max-w-6xl px-4">
        <BlurFade inView>
          <div className="mb-12 text-center">
            <span className="mb-4 inline-block rounded-full border border-cyan-400/30 bg-cyan-500/10 px-4 py-1 text-sm font-semibold text-cyan-300">
              قدرات المنصة
            </span>
            <h2 className="mb-4 text-4xl font-bold text-white md:text-5xl">ما الذي يقدمه Dentairec لعيادتك؟</h2>
            <p className="mx-auto max-w-2xl text-lg text-slate-400">
              تعرّف على الوظائف المتاحة، ثم تحقق من متطلبات تهيئة كل قناة وميزة لعيادتك.
            </p>
          </div>
        </BlurFade>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {CAPABILITIES.map(({ Icon, title, description }, index) => (
            <BlurFade key={title} delay={index * 0.08} inView className="h-full">
              <article className="h-full rounded-3xl border border-white/10 bg-white/5 p-6 backdrop-blur-xl">
                <div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-cyan-500/15 text-cyan-300">
                  <Icon className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3 className="mb-2 text-lg font-bold text-white">{title}</h3>
                <p className="text-sm leading-6 text-slate-400">{description}</p>
              </article>
            </BlurFade>
          ))}
        </div>

        <div className="mt-10 flex flex-wrap justify-center gap-4">
          <Link href="/solutions" className="rounded-full border border-white/20 px-6 py-3 font-semibold text-white transition hover:border-cyan-300 hover:text-cyan-200">
            استكشف الحلول
          </Link>
          <Link href="/register" className="rounded-full bg-cyan-400 px-6 py-3 font-bold text-slate-950 transition hover:bg-cyan-300">
            ابدأ تجربة العيادة
          </Link>
        </div>
      </div>
    </section>
  );
}
