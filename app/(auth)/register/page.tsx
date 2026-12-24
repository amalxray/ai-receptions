'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import PasswordInput from '@/components/ui/PasswordInput';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

function normalizeSlug(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

const COUNTRY_OPTIONS = [
  { code: 'PS', label: 'فلسطين', cities: ['القدس', 'رام الله', 'نابلس', 'الخليل', 'بيت لحم', 'جنين', 'طولكرم', 'غزة'] },
  { code: 'SA', label: 'السعودية', cities: ['الرياض', 'جدة', 'مكة المكرمة', 'المدينة المنورة', 'الدمام', 'الخبر', 'الطائف', 'أبها'] },
  { code: 'AE', label: 'الإمارات', cities: ['أبوظبي', 'دبي', 'الشارقة', 'عجمان', 'العين', 'رأس الخيمة', 'الفجيرة'] },
  { code: 'JO', label: 'الأردن', cities: ['عمّان', 'إربد', 'الزرقاء', 'العقبة', 'السلط', 'مادبا', 'الكرك'] },
  { code: 'KW', label: 'الكويت', cities: ['مدينة الكويت', 'حولي', 'السالمية', 'الفروانية', 'الجهراء', 'الأحمدي'] },
] as const;

export default function RegisterPage() {
  const router = useRouter();
  const t = useTranslations('auth');
  const [clinicName, setClinicName] = useState('');
  const [clinicSlug, setClinicSlug] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [activityType, setActivityType] = useState('clinic');
  const [country, setCountry] = useState('PS');
  const [city, setCity] = useState('');
  const cities = COUNTRY_OPTIONS.find((option) => option.code === country)?.cities ?? [];

  const ACTIVITY_OPTIONS = [
    { id: 'clinic', icon: '🦷', label: t('dentalClinic') },
    { id: 'imaging_center', icon: '🩻', label: t('imagingCenter') },
    { id: 'dental_lab', icon: '🦿', label: t('dentalLab') },
  ];

  const entityLabel =
    activityType === 'imaging_center' ? t('imagingCenter') : activityType === 'dental_lab' ? t('lab') : t('clinic');
  const entitySlugHint =
    activityType === 'imaging_center' ? 'xray-center' : activityType === 'dental_lab' ? 'dental-lab' : 'clinic-name';

  function humanizeError(message: string): string {
    if (!message) return t('unexpectedError');
    if (message.includes('already registered')) {
      return t('alreadyRegistered');
    }
    if (message.includes('already taken')) {
      return t('slugTaken');
    }
    if (message.includes('Password should be at least')) {
      return t('passwordTooShort');
    }
    if (message.includes('fetch') || message.includes('Failed to fetch') || message.includes('Network')) {
      return t('registerNetworkError');
    }
    return message;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    setIsSubmitting(true);

    if (password !== confirmPassword) {
      setError(t('passwordMismatch'));
      setIsSubmitting(false);
      return;
    }

    const slug = normalizeSlug(clinicSlug || clinicName);
    if (!slug) {
      setError(t('invalidClinicName'));
      setIsSubmitting(false);
      return;
    }

    try {
      // Server-side registration creates the confirmed auth user, clinic,
      // and clinic_users owner membership atomically (with rollback).
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          clinic_name: clinicName,
          clinic_slug: slug,
          activity_type: activityType,
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          country,
          city: city || null,
        }),
      });

      const result = await response.json();
      setIsSubmitting(false);

      if (!response.ok) {
        setError(humanizeError(result.error || t('createError')));
        return;
      }

      setMessage(t('registeredSuccess'));

      // Server created a confirmed auth user; redirect to login so the user
      // signs in with a fresh, real session.
      setTimeout(() => {
        router.replace('/login?registered=1');
      }, 1200);
    } catch (caught) {
      setError(t('registerNetworkError'));
      setIsSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-12 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-md rounded-[2rem] border border-slate-800 bg-slate-900/90 p-8 shadow-xl shadow-slate-950/30">
        <h1 className="text-3xl font-semibold text-white">
          {t('registerTitle', { entity: activityType === 'clinic' ? t('newClinic') : entityLabel })}
        </h1>
        <p className="mt-3 text-slate-400">{t('registerDescription')}</p>

        <fieldset className="mt-6 space-y-2">
          <legend className="text-sm font-medium text-slate-300">{t('activityType')}</legend>
          <div className="grid grid-cols-3 gap-2">
            {ACTIVITY_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setActivityType(option.id)}
                aria-pressed={activityType === option.id}
                className={`rounded-2xl border px-2 py-3 text-xs font-semibold transition ${
                  activityType === option.id
                    ? 'border-cyan-500 bg-cyan-500/15 text-cyan-100'
                    : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-600'
                }`}
              >
                <span className="block text-lg">{option.icon}</span>
                <span className="mt-1 block">{option.label}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <form className="mt-6 space-y-6" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="country" className="block text-sm font-medium text-slate-200">الدولة</label>
            <select id="country" name="country" value={country} onChange={(event) => { setCountry(event.target.value); setCity(''); }} required className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-950 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20">
              {COUNTRY_OPTIONS.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="city" className="block text-sm font-medium text-slate-200">المدينة <span className="text-slate-500">(اختياري)</span></label>
            <select id="city" name="city" value={city} onChange={(event) => setCity(event.target.value)} className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-950 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20">
              <option value="">اختر المدينة (اختياري)</option>
              {cities.map((cityName) => <option key={cityName} value={cityName}>{cityName}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="clinicName" className="block text-sm font-medium text-slate-200">
              {t('entityName', { entity: entityLabel })}
            </label>
            <input
              id="clinicName"
              value={clinicName}
              onChange={(event) => setClinicName(event.target.value)}
              className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-950 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
              placeholder={activityType === 'clinic' ? t('clinicNamePlaceholder') : `${entityLabel}`}
              required
            />
          </div>

          <div>
            <label htmlFor="phone" className="block text-sm font-medium text-slate-200">
              رقم هاتف العيادة (اختياري)
            </label>
            <input
              id="phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-950 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
              placeholder="059..."
              maxLength={30}
            />
          </div>

          <div>
            <label htmlFor="clinicSlug" className="block text-sm font-medium text-slate-200">
              {t('shortUrl', { entity: entityLabel })}
            </label>
            <input
              id="clinicSlug"
              value={clinicSlug}
              onChange={(event) => setClinicSlug(event.target.value)}
              className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-950 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
              placeholder={entitySlugHint}
            />
          </div>

          <div>
            <label htmlFor="email" className="block text-sm font-medium text-slate-200">
              {t('email')}
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-950 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
              placeholder="clinic@example.com"
              required
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-slate-200">
              {t('password')}
            </label>
            <PasswordInput
              id="password"
              name="password"
              value={password}
              onChange={(v) => setPassword(v)}
              placeholder="••••••••"
              className="mt-2"
              autoComplete="new-password"
              ignorePasswordManagers
              required
              minLength={ 6 }
            />
          </div>

          <div>
            <label htmlFor="confirmPassword" className="block text-sm font-medium text-slate-200">
              {t('confirmPassword')}
            </label>
            <PasswordInput
              id="confirmPassword"
              name="confirm_password"
              value={confirmPassword}
              onChange={(v) => setConfirmPassword(v)}
              placeholder="••••••••"
              className="mt-2"
              autoComplete="new-password"
              ignorePasswordManagers
              required
              minLength={ 6 }
            />
          </div>

          {error ? <p className="text-sm text-red-400">{error}</p> : null}
          {message ? <p className="text-sm text-emerald-400">{message}</p> : null}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-3xl bg-cyan-500 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? t('creating') : t('createEntity', { entity: entityLabel })}
          </button>
        </form>

        <div className="mt-6 text-center text-sm text-slate-500">
          <p>{t('hasAccount')}</p>
          <Link href="/login" className="text-cyan-300 hover:text-cyan-200">
            {t('signIn')}
          </Link>
        </div>
      </div>
    </main>
  );
}
