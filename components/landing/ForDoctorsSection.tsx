'use client';

import { BlurFade } from '@/components/ui/blur-fade';
import { motion } from 'framer-motion';
import Link from 'next/link';
import {
  LayoutDashboard,
  TrendingUp,
  Smartphone,
  Megaphone,
  Network,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';

/**
 * FOR DOCTORS SECTION — premium dark glassmorphism grid for clinic owners.
 */
type Feature = {
  Icon: LucideIcon;
  title: string;
  description: string;
  iconStyle: string;
};

const FEATURES: Feature[] = [
  {
    Icon: LayoutDashboard,
    title: 'لوحة إدارة العيادة',
    description: 'أدوات لإدارة المواعيد والمرضى والبيانات المتاحة في الحساب.',
    iconStyle: 'bg-cyan-500/15 text-cyan-300',
  },
  {
    Icon: TrendingUp,
    title: 'أدوات مالية وتقارير',
    description: 'راجع بيانات الإيرادات والمصروفات والتقارير المتاحة في لوحة العيادة.',
    iconStyle: 'bg-emerald-500/15 text-emerald-300',
  },
  {
    Icon: Smartphone,
    title: 'إدارة من أي مكان',
    description: 'افتح لوحة العيادة من متصفح الجوال أو الحاسوب.',
    iconStyle: 'bg-violet-500/15 text-violet-300',
  },
  {
    Icon: Megaphone,
    title: 'صفحة عامة ورمز QR',
    description: 'شارك معلومات العيادة وخدماتها عبر صفحة عامة ورمز QR؛ لا يضمن ذلك وحده اكتساب مرضى جدد.',
    iconStyle: 'bg-amber-500/15 text-amber-300',
  },
  {
    Icon: Network,
    title: 'إدارة الإحالات',
    description: 'نظّم الإحالات والملفات المرتبطة بها ضمن مسارات العيادة المتاحة.',
    iconStyle: 'bg-cyan-500/15 text-cyan-300',
  },
  {
    Icon: ShieldCheck,
    title: 'صلاحيات وعزل البيانات',
    description: 'تنظم صلاحيات المستخدمين الوصول إلى بيانات العيادة؛ راجع صفحة الخصوصية لمعرفة تفاصيل معالجة البيانات.',
    iconStyle: 'bg-violet-500/15 text-violet-300',
  },
];

export default function ForDoctorsSection() {
  return (
    <section id="for-doctors" className="relative overflow-hidden bg-slate-950 py-24 text-white">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -left-24 top-0 h-96 w-96 rounded-full bg-violet-600/20 blur-[120px]" />
        <div className="absolute -right-24 bottom-0 h-96 w-96 rounded-full bg-cyan-500/15 blur-[120px]" />
      </div>
      <div className="relative mx-auto max-w-6xl px-4">
        <BlurFade inView>
          <div className="mb-16 text-center">
            <span className="mb-4 inline-block rounded-full border border-violet-400/30 bg-violet-500/10 px-4 py-1 text-sm font-semibold text-violet-300">
              للأطباء
            </span>
            <h2 className="mb-4 text-4xl font-bold text-white md:text-5xl">
              مصممة خصيصاً{' '}
              <span className="bg-gradient-to-r from-cyan-300 to-violet-400 bg-clip-text text-transparent">
                لأصحاب العيادات
              </span>
            </h2>
            <p className="mx-auto max-w-2xl text-lg text-slate-400">
              أدوات لإدارة المحادثات والمواعيد والملفات وشؤون العيادة.
            </p>
          </div>
        </BlurFade>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, idx) => (
            <BlurFade key={feature.title} delay={idx * 0.08} inView className="h-full">
              <motion.div
                whileHover={{ y: -5, scale: 1.02 }}
                whileTap={{ scale: 0.99 }}
                className="group relative h-full overflow-hidden rounded-3xl border border-white/10 bg-white/5 p-6 backdrop-blur-xl transition-shadow duration-300 hover:border-cyan-500/50 hover:shadow-[0_0_30px_rgba(34,211,238,0.25)]"
              >
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-br from-cyan-500/10 via-transparent to-violet-500/10 opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
                <div className="relative z-10">
                  <div className={`mb-4 grid h-14 w-14 place-items-center rounded-2xl ${feature.iconStyle}`}>
                    <feature.Icon className="h-7 w-7" aria-hidden="true" />
                  </div>
                  <h3 className="mb-2 text-lg font-bold text-white">{feature.title}</h3>
                  <p className="text-sm leading-relaxed text-slate-400">{feature.description}</p>
                </div>
              </motion.div>
            </BlurFade>
          ))}
        </div>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Link
            href="/register"
            className="inline-flex items-center justify-center rounded-full bg-cyan-400 px-6 py-3 font-bold text-slate-950 transition hover:bg-cyan-300"
          >
            ابدأ تجربة عيادتك
          </Link>
          <Link
            href="/solutions"
            className="inline-flex items-center justify-center rounded-full border border-slate-600 px-6 py-3 font-semibold text-slate-100 transition hover:border-cyan-300 hover:text-cyan-200"
          >
            استعرض حلول الاستقبال والحجز
          </Link>
        </div>
      </div>
    </section>
  );
}