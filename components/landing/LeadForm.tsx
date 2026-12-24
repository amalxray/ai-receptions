'use client';

import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import LandingButton from './LandingButton';
import { captureCurrentMarketingAttribution } from '@/components/analytics/MarketingAnalytics';
import { trackMarketingEvent } from '@/lib/analytics/marketingEvents';
import { buildPublicLeadPayload } from '@/lib/analytics/leadCapture';

export default function LeadForm() {
  const reducedMotion = useReducedMotion();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [country, setCountry] = useState('');
  const [city, setCity] = useState('');
  const [need, setNeed] = useState('');
  const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus('submitting');
    try {
      const attribution = captureCurrentMarketingAttribution();
      const requestId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPublicLeadPayload({
          name,
          phone,
          email,
          country,
          city,
          need,
          attribution,
          requestId,
        })),
      });
      if (res.ok) {
        trackMarketingEvent('contact_request_submitted', {
          country,
          need,
          lead_source: attribution.source ?? 'landing_page',
        });
        setStatus('success');
        setMessage('تم استلام طلب التواصل.');
      } else {
        setStatus('error');
        setMessage('حدث خطأ، حاول مرة أخرى.');
      }
    } catch {
      setStatus('error');
      setMessage('حدث خطأ، حاول مرة أخرى.');
    }
  }

  return (
    <section id="founding" className="relative isolate overflow-hidden bg-[#FAFBFC] py-20 text-slate-900 lg:py-28">
      <div aria-hidden="true" className="pointer-events-none absolute -left-16 top-0 -z-10 h-72 w-72 rounded-full bg-[#8B5CF6]/15 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-16 bottom-0 -z-10 h-72 w-72 rounded-full bg-[#0EA5E9]/15 blur-3xl" />
      <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: reducedMotion ? 0 : 0.6 }}
          className="rounded-3xl border border-[#E2E8F0] bg-white/90 p-8 shadow-xl shadow-slate-900/5 backdrop-blur-sm"
        >
          <motion.h2 initial={{ opacity: 0, y: reducedMotion ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: reducedMotion ? 0 : 0.05 }} className="text-center font-heading text-3xl font-extrabold text-slate-900">
            اطلب عرضاً توضيحياً لعيادتك
          </motion.h2>
          <motion.p initial={{ opacity: 0, y: reducedMotion ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: reducedMotion ? 0 : 0.1 }} className="mt-3 text-center text-sm text-slate-600">
            أرسل بيانات عيادتك واحتياجك، وسيتواصل معك فريق Dentairec لشرح الحلول المناسبة.
          </motion.p>

          <form onSubmit={handleSubmit} className="mt-8 grid gap-4 [&_label]:text-slate-800">
            <motion.div initial={{ opacity: 0, y: reducedMotion ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: reducedMotion ? 0 : 0.15 }}>
              <label className="mb-1 block text-sm font-semibold">الاسم</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="اسمك الكامل"
                className="w-full rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#8B5CF6]/20"
              />
            </motion.div>
            <motion.div initial={{ opacity: 0, y: reducedMotion ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: reducedMotion ? 0 : 0.2 }}>
              <label className="mb-1 block text-sm font-semibold">رقم الهاتف</label>
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="05X-XXX-XXXX"
                className="w-full rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#8B5CF6]/20"
              />
            </motion.div>
            <motion.div initial={{ opacity: 0, y: reducedMotion ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: reducedMotion ? 0 : 0.25 }}>
              <label className="mb-1 block text-sm font-semibold">البريد الإلكتروني (اختياري)</label>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                type="email"
                maxLength={254}
                placeholder="clinic@example.com"
                className="w-full rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#8B5CF6]/20"
              />
            </motion.div>
            <motion.div initial={{ opacity: 0, y: reducedMotion ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: reducedMotion ? 0 : 0.3 }}>
              <label htmlFor="lead-country" className="mb-1 block text-sm font-semibold">الدولة</label>
              <select
                id="lead-country"
                required
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#8B5CF6]/20"
              >
                <option value="">اختر الدولة</option>
                <option value="PS">فلسطين</option>
                <option value="JO">الأردن</option>
                <option value="SA">السعودية</option>
                <option value="AE">الإمارات</option>
                <option value="KW">الكويت</option>
                <option value="QA">قطر</option>
                <option value="BH">البحرين</option>
                <option value="OM">عُمان</option>
                <option value="other">أخرى</option>
              </select>
            </motion.div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="lead-city" className="mb-1 block text-sm font-semibold">المدينة (اختياري)</label>
                <input
                  id="lead-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  maxLength={100}
                  placeholder="مثال: نابلس"
                  className="w-full rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#8B5CF6]/20"
                />
              </div>
              <div>
                <label htmlFor="lead-need" className="mb-1 block text-sm font-semibold">ما الذي تبحث عنه؟</label>
                <select
                  id="lead-need"
                  required
                  value={need}
                  onChange={(e) => setNeed(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#8B5CF6]/20"
                >
                  <option value="">اختر الاحتياج</option>
                  <option value="ai_reception">استقبال ذكي للعيادة</option>
                  <option value="online_booking">حجز ومواعيد</option>
                  <option value="clinic_management">إدارة العيادة</option>
                  <option value="imaging_workflow">سير عمل التصوير الطبي</option>
                  <option value="other">احتياج آخر</option>
                </select>
              </div>
            </div>

            {status === 'success' && (
              <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-600">{message}</p>
            )}
            {status === 'error' && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-600">{message}</p>}

            <LandingButton
              type="submit"
              size="lg"
              className="w-full"
              disabled={status === 'submitting' || status === 'success'}
            >
              {status === 'submitting' ? 'جارٍ الإرسال...' : 'أرسل طلب التواصل ←'}
            </LandingButton>
          </form>
        </motion.div>
      </div>
    </section>
  );
}