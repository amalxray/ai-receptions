'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import PasswordInput from '@/components/ui/PasswordInput';
import { supabase } from '@/lib/supabase';
import { isSafeDashboardPath, isSafeAdminPath, isSafeInvitePath } from '@/lib/services/dashboardPaths';
import { PRODUCTION_BASE_URL } from '@/lib/communications/links';
import { tenantSlugFromHostname } from '@/lib/vercel/domains';
import { useLocale, useTranslations } from 'next-intl';
import { isPublicPlanId } from '@/lib/analytics/marketingAttribution';
import { planSubscriptionHref } from '@/lib/analytics/registrationFlow';
import { captureCurrentMarketingAttribution } from '@/components/analytics/MarketingAnalytics';

export default function LoginPage() {
  const router = useRouter();
  const t = useTranslations('auth');
  const locale = useLocale();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    captureCurrentMarketingAttribution();
  }, []);

  function humanizeError(message: string): string {
    if (!message) return t('loginFailed');
    if (message.includes('Invalid login credentials')) {
      return t('invalidCredentials');
    }
    if (message.includes('Email not confirmed')) {
      return t('emailUnconfirmed');
    }
    if (message.includes('fetch') || message.includes('Failed to fetch') || message.includes('Network')) {
      return t('networkError');
    }
    if (message.includes('rate limit') || message.includes('Too many')) {
      return t('rateLimit');
    }
    return message;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (signInError) {
        setError(humanizeError(signInError.message));
        setIsSubmitting(false);
        return;
      }

      // `?next=` is honored only for safe internal paths (open-redirect guard):
      // dashboard destinations AND team-invitation links (/invite/{token}).
      const requested = new URLSearchParams(window.location.search).get('next');
      const selectedPlanValue = new URLSearchParams(window.location.search).get('plan');
      const selectedPlan = isPublicPlanId(selectedPlanValue) ? selectedPlanValue : null;
      const safeRequested =
        isSafeDashboardPath(requested) || isSafeInvitePath(requested) ? requested : null;

      const tenantSlug = tenantSlugFromHostname(window.location.hostname);

      // Platform owner takes priority over any clinic membership → the platform domain.
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user.id;
      if (userId) {
        const { data: platformAdmin } = await supabase
          .from('platform_admins')
          .select('user_id')
          .eq('user_id', userId)
          .maybeSingle();
        if (platformAdmin) {
          const adminPath = isSafeAdminPath(requested) ? requested : '/admin';
          if (tenantSlug || window.location.hostname === 'dentairec.com') {
            window.location.replace(new URL(adminPath, PRODUCTION_BASE_URL).toString());
          } else {
            router.replace(adminPath);
          }
          return;
        }

        if (tenantSlug) {
          const { data: clinic, error: clinicError } = await supabase
            .from('clinics')
            .select('id')
            .eq('slug', tenantSlug)
            .is('deleted_at', null)
            .maybeSingle();

          if (clinicError) throw clinicError;

          const { data: membership, error: membershipError } = clinic
            ? await supabase
                .from('clinic_users')
                .select('clinic_id')
                .eq('user_id', userId)
                .eq('clinic_id', clinic.id)
                .is('deleted_at', null)
                .limit(1)
                .maybeSingle()
            : { data: null, error: null };

          if (membershipError) throw membershipError;

          if (!membership) {
            const { error: signOutError } = await supabase.auth.signOut();
            if (signOutError) throw signOutError;
            setError(t('wrongClinic'));
            setIsSubmitting(false);
            return;
          }

          const requestedSlug = safeRequested?.split('/')[2];
          const destination =
            safeRequested && isSafeInvitePath(safeRequested)
              ? safeRequested
              : requestedSlug === tenantSlug
                ? safeRequested
                : selectedPlan
                  ? planSubscriptionHref(tenantSlug, selectedPlan)
                  : `/dashboard/${encodeURIComponent(tenantSlug)}/overview`;
          router.replace(destination);
          return;
        }

        const { data: membership } = await supabase
          .from('clinic_users')
          .select('clinic:clinics(slug)')
          .eq('user_id', userId)
          .is('deleted_at', null)
          .limit(1)
          .maybeSingle();
        const clinic = Array.isArray(membership?.clinic) ? membership?.clinic[0] : membership?.clinic;
        if (clinic?.slug) {
          router.replace(
            safeRequested ??
              (selectedPlan
                ? planSubscriptionHref(clinic.slug, selectedPlan)
                : `/dashboard/${encodeURIComponent(clinic.slug)}/overview`),
          );
          return;
        }
      }

      router.replace(safeRequested ?? '/dashboard');
    } catch (caught) {
      setError(t('networkError'));
      setIsSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-12 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-md rounded-[2rem] border border-slate-800 bg-slate-900/90 p-8 shadow-xl shadow-slate-950/30">
        <h1 className="text-3xl font-semibold text-white">{t('loginTitle')}</h1>
        <p className="mt-3 text-slate-400">{t('loginDescription')}</p>

        <form className="mt-8 space-y-6" onSubmit={handleSubmit}>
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
              placeholder={t('emailPlaceholder')}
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
              showPasswordLabel={t('showPassword')}
              hidePasswordLabel={t('hidePassword')}
              required
            />
          </div>

          {error ? <p className="text-sm text-red-400">{error}</p> : null}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-3xl bg-cyan-500 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? t('submitting') : t('signIn')}
          </button>
        </form>

        <div className="mt-6 text-center text-sm text-slate-500">
          <p>{t('noAccount')}</p>
          <Link href={locale === 'en' ? '/en/register' : '/register'} className="mt-1 inline-block font-medium text-cyan-300 hover:text-cyan-200">
            {t('createAccount')}
          </Link>
          <p className="mt-3">
            <Link href="/forgot-password" className="font-medium text-cyan-300 hover:text-cyan-200">
              {t('forgotPassword')}
            </Link>
          </p>
        </div>

        <div className="mt-8 text-center">
          <Link href={locale === 'en' ? '/en' : '/'} className="text-sm font-medium text-cyan-300 hover:text-cyan-200">
            {t('home')}
          </Link>
        </div>
      </div>
    </main>
  );
}
