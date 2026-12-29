'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import PasswordInput from '@/components/ui/PasswordInput';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  captureCurrentMarketingAttribution,
  getStoredMarketingAttribution,
} from '@/components/analytics/MarketingAnalytics';
import { isPublicPlanId, withMarketingAttribution } from '@/lib/analytics/marketingAttribution';
import type { PublicPlanId } from '@/lib/analytics/marketingAttribution';
import { trackMarketingEvent } from '@/lib/analytics/marketingEvents';
import { getGa4ClientId, getGa4SessionId, hasAnalyticsConsent } from '@/lib/analytics/ga4SessionId';
import { registrationLoginHref } from '@/lib/analytics/registrationFlow';
import { ACTIVITY_TYPES, type ActivityType } from '@/lib/services/activityTypes';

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

const ENGLISH_COUNTRY_LABELS: Record<(typeof COUNTRY_OPTIONS)[number]['code'], string> = {
  PS: 'Palestine',
  SA: 'Saudi Arabia',
  AE: 'United Arab Emirates',
  JO: 'Jordan',
  KW: 'Kuwait',
};

const ENGLISH_CITY_LABELS: Record<string, string> = {
  'القدس': 'Jerusalem',
  'رام الله': 'Ramallah',
  'نابلس': 'Nablus',
  'الخليل': 'Hebron',
  'بيت لحم': 'Bethlehem',
  'جنين': 'Jenin',
  'طولكرم': 'Tulkarm',
  'غزة': 'Gaza',
  'الرياض': 'Riyadh',
  'جدة': 'Jeddah',
  'مكة المكرمة': 'Mecca',
  'المدينة المنورة': 'Medina',
  'الدمام': 'Dammam',
  'الخبر': 'Al Khobar',
  'الطائف': 'Taif',
  'أبها': 'Abha',
  'أبوظبي': 'Abu Dhabi',
  'دبي': 'Dubai',
  'الشارقة': 'Sharjah',
  'عجمان': 'Ajman',
  'العين': 'Al Ain',
  'رأس الخيمة': 'Ras Al Khaimah',
  'الفجيرة': 'Fujairah',
  'عمّان': 'Amman',
  'إربد': 'Irbid',
  'الزرقاء': 'Zarqa',
  'العقبة': 'Aqaba',
  'السلط': 'Salt',
  'مادبا': 'Madaba',
  'الكرك': 'Karak',
  'مدينة الكويت': 'Kuwait City',
  'حولي': 'Hawalli',
  'السالمية': 'Salmiya',
  'الفروانية': 'Farwaniya',
  'الجهراء': 'Jahra',
  'الأحمدي': 'Ahmadi',
};

function localizedRegistrationLoginHref(
  locale: string,
  plan: PublicPlanId | null,
  registered = false,
): string {
  const href = registrationLoginHref(plan, registered);
  return locale === 'en' ? `/en/login${href.slice('/login'.length)}` : href;
}

export default function RegisterPage() {
  const router = useRouter();
  const t = useTranslations('auth');
  const locale = useLocale();
  const [clinicName, setClinicName] = useState('');
  const [clinicSlug, setClinicSlug] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [enabledActivities, setEnabledActivities] = useState<ActivityType[]>(['clinic']);
  const [activityType, setActivityType] = useState<ActivityType>('clinic');
  const [country, setCountry] = useState('PS');
  const [city, setCity] = useState('');
  const [selectedPlan, setSelectedPlan] = useState<PublicPlanId | null>(null);
  const registrationStarted = useRef(false);
  const cities = COUNTRY_OPTIONS.find((option) => option.code === country)?.cities ?? [];

  useEffect(() => {
    const requestedPlan = new URLSearchParams(window.location.search).get('plan');
    const plan = isPublicPlanId(requestedPlan) ? requestedPlan : null;
    captureCurrentMarketingAttribution();
    setSelectedPlan(plan);
    if (!registrationStarted.current) {
      trackMarketingEvent('registration_started', {
        ...(plan ? { plan_id: plan } : {}),
      });
      registrationStarted.current = true;
    }
  }, []);

  const ACTIVITY_OPTIONS = [
    { id: 'clinic', icon: '🦷', label: t('dentalClinic') },
    { id: 'imaging_center', icon: '🩻', label: t('imagingCenter') },
    { id: 'dental_lab', icon: '🦿', label: t('dentalLab') },
  ];

  function toggleActivity(activity: ActivityType) {
    if (enabledActivities.includes(activity)) {
      if (enabledActivities.length === 1) return;
      const next = enabledActivities.filter((item) => item !== activity);
      if (activityType === activity) setActivityType(next[0]);
      setEnabledActivities(next);
      return;
    }
    setEnabledActivities([...ACTIVITY_TYPES.filter((item) => enabledActivities.includes(item) || item === activity)]);
  }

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
      const [gaClientId, gaSessionId] = await Promise.all([
        getGa4ClientId(),
        getGa4SessionId(),
      ]);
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
          enabled_activities: enabledActivities,
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          country,
          city: city || null,
          ...(selectedPlan ? { selected_plan_id: selectedPlan } : {}),
          analytics_consent: hasAnalyticsConsent(),
          ...(gaClientId ? { ga_client_id: gaClientId } : {}),
          ...(gaSessionId ? { ga_session_id: gaSessionId } : {}),
          attribution: captureCurrentMarketingAttribution(),
        }),
      });

      const result = await response.json();
      setIsSubmitting(false);

      if (!response.ok) {
        setError(humanizeError(result.error || t('createError')));
        return;
      }

      trackMarketingEvent('registration_completed', {
        ...(selectedPlan ? { plan_id: selectedPlan } : {}),
        activity_type: activityType,
      });
      setMessage(t('registeredSuccess'));

      // Server created a confirmed auth user; redirect to login so the user
      // signs in with a fresh, real session.
      setTimeout(() => {
        const href = localizedRegistrationLoginHref(locale, selectedPlan, true);
        router.replace(withMarketingAttribution(href, window.location.search, getStoredMarketingAttribution()));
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
        {locale === 'en' ? (
          <p className="mt-3 rounded-xl border border-slate-800 px-4 py-3 text-sm leading-6 text-slate-300">
            Registration starts a 30-day free trial. No credit card is required. You can choose a paid plan after account creation; your subscription remains on the trial plan until then.
          </p>
        ) : null}
        {selectedPlan ? (
          <p className="mt-3 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-3 text-sm text-cyan-100">
            {locale === 'en'
              ? `Preferred plan: ${selectedPlan === 'basic' ? 'Basic' : selectedPlan === 'advanced' ? 'Advanced' : 'Center'}. Registration begins with the 30-day free trial. After account creation, you can continue to the subscription page.`
              : `تم اختيار باقة ${selectedPlan === 'basic' ? 'طبيب' : selectedPlan === 'advanced' ? 'عيادة' : 'مركز'}. بعد إنشاء الحساب ستنتقل إلى صفحة الاشتراك لإكمال اختيارك.`}
          </p>
        ) : null}

        <fieldset className="mt-6 space-y-2">
          <legend className="text-sm font-medium text-slate-300">{locale === 'en' ? 'Enabled activities' : 'الأنشطة المفعّلة'}</legend>
          <div className="grid grid-cols-3 gap-2">
            {ACTIVITY_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => toggleActivity(option.id as ActivityType)}
                aria-pressed={enabledActivities.includes(option.id as ActivityType)}
                className={`rounded-2xl border px-2 py-3 text-xs font-semibold transition ${
                  enabledActivities.includes(option.id as ActivityType)
                    ? 'border-cyan-500 bg-cyan-500/15 text-cyan-100'
                    : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-600'
                }`}
              >
                <span className="block text-lg">{option.icon}</span>
                <span className="mt-1 block">{option.label}</span>
              </button>
            ))}
          </div>
          <p className="pt-2 text-xs font-medium text-slate-300">
            {locale === 'en' ? 'Choose the primary activity:' : 'اختر النشاط الأساسي:'}
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {enabledActivities.map((activity) => {
              const option = ACTIVITY_OPTIONS.find((item) => item.id === activity);
              return (
                <label key={activity} className="flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="radio"
                    name="primary_activity"
                    value={activity}
                    checked={activityType === activity}
                    onChange={() => setActivityType(activity)}
                  />
                  {option?.label}
                </label>
              );
            })}
          </div>
        </fieldset>

        <form className="mt-6 space-y-6" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="country" className="block text-sm font-medium text-slate-200">
              {locale === 'en' ? 'Country' : 'الدولة'}
            </label>
            <select id="country" name="country" value={country} onChange={(event) => { setCountry(event.target.value); setCity(''); }} required className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-950 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20">
              {COUNTRY_OPTIONS.map((option) => (
                <option key={option.code} value={option.code}>
                  {locale === 'en' ? ENGLISH_COUNTRY_LABELS[option.code] : option.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="city" className="block text-sm font-medium text-slate-200">
              {locale === 'en' ? 'City (optional)' : <>المدينة <span className="text-slate-500">(اختياري)</span></>}
            </label>
            <select id="city" name="city" value={city} onChange={(event) => setCity(event.target.value)} className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-950 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20">
              <option value="">{locale === 'en' ? 'Select a city (optional)' : 'اختر المدينة (اختياري)'}</option>
              {cities.map((cityName) => (
                <option key={cityName} value={cityName}>
                  {locale === 'en' ? ENGLISH_CITY_LABELS[cityName] : cityName}
                </option>
              ))}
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
              {locale === 'en' ? 'Clinic phone number (optional)' : 'رقم هاتف العيادة (اختياري)'}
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
              showPasswordLabel={t('showPassword')}
              hidePasswordLabel={t('hidePassword')}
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
              showPasswordLabel={t('showPassword')}
              hidePasswordLabel={t('hidePassword')}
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
          <Link
            href={localizedRegistrationLoginHref(locale, selectedPlan)}
            className="text-cyan-300 hover:text-cyan-200"
          >
            {t('signIn')}
          </Link>
        </div>
      </div>
    </main>
  );
}
