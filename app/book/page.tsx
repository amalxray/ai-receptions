'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { format12h } from '@/lib/time/format';
import { DatePicker } from '@/components/booking/DatePicker';
import { formatArabicDate, monthKey, startOfDay, toISODate } from '@/lib/booking/calendar';
import ReviewPromptModal from '@/components/public/ReviewPromptModal';
import BookingConfirmationCard from '@/components/public/BookingConfirmationCard';
import GoogleSignInButton from '@/components/auth/GoogleSignInButton';
import { getSupabasePortalBrowserClient } from '@/lib/supabase/portalBrowser';
import { useLocale, useTranslations } from 'next-intl';
import EnablePushNotifications from '@/components/public/EnablePushNotifications';

type Service = { id: string; name: string; description: string | null; duration_minutes: number; price: number | null };
type Provider = { id: string; name: string; title: string | null };
type BookingStep = 'service' | 'provider' | 'date' | 'time' | 'patient' | 'confirm' | 'success';
type PortalIdentity = { clinic_id: string; patient_id: string; email: string };

/**
 * #39 — keep the booking selection in the URL (?step&service&provider&date&time)
 * WITHOUT navigation (replaceState): a mobile reload / accidental back gesture
 * lands the patient exactly where they were instead of restarting the flow.
 */
function syncBookingUrl(patch: Record<string, string | null>) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === '') url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  window.history.replaceState(null, '', url.toString());
}

type ClinicResolution =
  | { status: 'loading'; clinic: null }
  | { status: 'ready'; clinic: { id: string; slug: string; name: string; activity_type?: 'clinic' | 'imaging_center' | 'dental_lab'; latitude: number | null; longitude: number | null; address: string | null; phone: string | null } }
  | { status: 'not-found'; clinic: null };

function BookingForm() {
  const locale = useLocale();
  const t = useTranslations('booking');
  const searchParams = useSearchParams();
  const clinicIdParam = searchParams.get('clinic_id')?.trim() || undefined;
  const requestedSlug = searchParams.get('slug')?.trim() || undefined;
  const slugParam = clinicIdParam ? undefined : requestedSlug;
  const actionParam = searchParams.get('action') || undefined;
  const appointmentIdParam = searchParams.get('appointment_id') || undefined;
  const tokenParam = searchParams.get('token') || undefined;

  const [clinic, setClinic] = useState<ClinicResolution>({ status: 'loading', clinic: null });
  const [deepLinkState, setDeepLinkState] = useState<{ status: 'idle' | 'processing' | 'done' | 'error'; message: string | null }>({ status: 'idle', message: null });
  const [step, setStep] = useState<BookingStep>('service');
  const [services, setServices] = useState<Service[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [slots, setSlots] = useState<string[]>([]);
  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [selectedProvider, setSelectedProvider] = useState<Provider | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedSlot, setSelectedSlot] = useState<string>('');
  const [patientInfo, setPatientInfo] = useState({ name: '', phone: '', email: '' });
  const [portalIdentity, setPortalIdentity] = useState<PortalIdentity | null>(null);
  const [portalIdentityLoading, setPortalIdentityLoading] = useState(false);
  const [portalIdentityError, setPortalIdentityError] = useState<string | null>(null);
  const [portalProfileNotice, setPortalProfileNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState<'services' | 'providers' | 'slots' | 'booking' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bookingResult, setBookingResult] = useState<{ appointment_id: string; patient_id: string; date: string; time: string; service: string; provider_id: string; patient_name: string; status: string; booking_token: string; portal_linked: boolean } | null>(null);
  const [lifecycleMessage, setLifecycleMessage] = useState<string | null>(null);
  const [lifecycleError, setLifecycleError] = useState<string | null>(null);
  const [lifecycleLoading, setLifecycleLoading] = useState<'confirm' | 'cancel' | null>(null);
  // Phase 3a — post-booking review prompt (display only; booking logic untouched).
  const [showReviewModal, setShowReviewModal] = useState(false);
  // Step 3 calendar: the visible month (controlled) + the days the provider
  // cannot work on, fetched per month from /api/booking/calendar.
  const [calendarMonth, setCalendarMonth] = useState('');
  const [closedDays, setClosedDays] = useState<string[]>([]);
  const [workingWeekdays, setWorkingWeekdays] = useState<number[] | null>(null);
  const [calendarLoading, setCalendarLoading] = useState(false);
  // Last day that came back with zero free slots — surfaced on the calendar so
  // the patient immediately knows why they landed back on the date step.
  const [emptyDate, setEmptyDate] = useState('');

  // Resolve the public clinic first. Never falls back to a fake/default clinic.
  useEffect(() => {
    let cancelled = false;
    setClinic({ status: 'loading', clinic: null });
    const params = new URLSearchParams();
    if (clinicIdParam) {
      params.set('clinic_id', clinicIdParam);
    } else if (slugParam) {
      params.set('slug', slugParam);
    }
    const qs = params.toString();

    if (!qs) {
      if (!cancelled) setClinic({ status: 'not-found', clinic: null });
      return;
    }

    fetch(`/api/booking/clinic?${qs}`)
      .then(async (res) => {
        if (res.status === 404) {
          if (!cancelled) setClinic({ status: 'not-found', clinic: null });
          return null;
        }
        if (!res.ok) throw new Error('Failed to resolve clinic');
        return res.json();
      })
      .then((body) => {
        if (cancelled || !body) return;
        setClinic({ status: 'ready', clinic: body.data });
      })
      .catch(() => {
        if (!cancelled) setClinic({ status: 'not-found', clinic: null });
      });
    return () => { cancelled = true; };
  }, [clinicIdParam, slugParam]);

  const clinicId = clinic.status === 'ready' ? clinic.clinic.id : null;
  const portalBookingIdentity = portalIdentity?.clinic_id === clinicId ? portalIdentity : null;

  useEffect(() => {
    if (!clinicId) return;

    let cancelled = false;
    setPortalIdentityLoading(true);
    setPortalIdentityError(null);
    setPortalProfileNotice(null);

    void (async () => {
      try {
        const response = await fetch('/api/portal/identity', { credentials: 'include' });
        if (response.status === 401) {
          if (!cancelled) setPortalIdentity(null);
          return;
        }
        if (!response.ok) throw new Error('PORTAL_IDENTITY_LOOKUP_FAILED');

        const body = (await response.json()) as { linked?: boolean; identity?: PortalIdentity };
        const identity = body.identity;
        if (!body.linked || !identity || identity.clinic_id !== clinicId) {
          if (!cancelled) setPortalIdentity(null);
          return;
        }

        let accountName = '';
        let accountEmail = identity.email;
        try {
          const { data, error: authError } = await getSupabasePortalBrowserClient().auth.getUser();
          if (authError || !data.user) {
            if (!cancelled) setPortalProfileNotice('تعذر تحميل الاسم من الحساب؛ يمكنك إدخاله يدوياً.');
          } else {
            const metadata = data.user.user_metadata ?? {};
            const name = [metadata.full_name, metadata.name, metadata.display_name]
              .find((value): value is string => typeof value === 'string' && value.trim().length > 0);
            accountName = name?.trim() ?? '';
            accountEmail = identity.email || data.user.email || '';
          }
        } catch {
          if (!cancelled) setPortalProfileNotice('تعذر تحميل الاسم من الحساب؛ يمكنك إدخاله يدوياً.');
        }

        if (!cancelled) {
          setPortalIdentity(identity);
          setPatientInfo((current) => ({
            ...current,
            name: current.name || accountName,
            email: current.email || accountEmail,
          }));
        }
      } catch {
        if (!cancelled) {
          setPortalIdentity(null);
          setPortalIdentityError('تعذر التحقق من ربط حساب البوابة؛ سيُستكمل الحجز كحجز عام.');
        }
      } finally {
        if (!cancelled) setPortalIdentityLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [clinicId]);

  // Handle secure deep links from email (action=confirm|cancel&appointment_id&token=...)
  useEffect(() => {
    if (!clinicId || !actionParam || !appointmentIdParam || !tokenParam) return;
    if (actionParam !== 'confirm' && actionParam !== 'cancel') {
      setDeepLinkState({ status: 'error', message: t('invalidAction') });
      return;
    }
    if (deepLinkState.status !== 'idle') return;

    setDeepLinkState({ status: 'processing', message: null });
    const endpoint = actionParam === 'confirm' ? '/api/booking/confirm' : '/api/booking/cancel';

    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clinic_id: clinicId,
        appointment_id: appointmentIdParam,
        token: tokenParam,
      }),
    })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || t('operationFailed'));
        setDeepLinkState({
          status: 'done',
          message: actionParam === 'confirm' ? t('confirmedSuccess') : t('cancelledSuccess'),
        });
      })
      .catch((err) => {
        setDeepLinkState({
          status: 'error',
          message: err instanceof Error ? err.message : t('operationError'),
        });
      });
  }, [clinicId, actionParam, appointmentIdParam, tokenParam, deepLinkState.status]);

  // Step 1: Load services once clinic is resolved
  useEffect(() => {
    if (!clinicId) return;
    let cancelled = false;
    setLoading('services');
    setError(null);
    fetch(`/api/booking/services?clinic_id=${encodeURIComponent(clinicId)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load services');
        return res.json();
      })
      .then((body) => {
        if (!cancelled) setServices(body.data.services || []);
      })
      .catch(() => {
        if (!cancelled) setError(t('servicesLoadError'));
      })
      .finally(() => {
        if (!cancelled) setLoading(null);
      });
    return () => { cancelled = true; };
  }, [clinicId]);

  // Step 2: Load providers when service selected
  useEffect(() => {
    if (!selectedService) {
      setProviders([]);
      return;
    }
    let cancelled = false;
    setLoading('providers');
    setError(null);
    fetch(`/api/booking/providers?clinic_id=${encodeURIComponent(clinicId)}&service_id=${encodeURIComponent(selectedService.id)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load providers');
        return res.json();
      })
      .then((body) => {
        if (!cancelled) setProviders(body.data.providers || []);
      })
      .catch(() => {
        if (!cancelled) setError(t('providersLoadError'));
      })
      .finally(() => {
        if (!cancelled) setLoading(null);
      });
    return () => { cancelled = true; };
  }, [selectedService, clinicId]);

  // Step 4: Load slots when date + provider selected
  useEffect(() => {
    if (!selectedProvider || !selectedDate || !selectedService) {
      setSlots([]);
      return;
    }
    let cancelled = false;
    setLoading('slots');
    setError(null);
    fetch(`/api/booking/availability?clinic_id=${encodeURIComponent(clinicId)}&provider_id=${encodeURIComponent(selectedProvider.id)}&date=${encodeURIComponent(selectedDate)}&service_id=${encodeURIComponent(selectedService.id)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load slots');
        return res.json();
      })
      .then((body) => {
        if (cancelled) return;
        const nextSlots: string[] = body.data.slots || [];
        setSlots(nextSlots);
        // Remember the dead end so the calendar can explain it on the way back.
        setEmptyDate(nextSlots.length === 0 ? selectedDate : '');
      })
      .catch(() => {
        if (!cancelled) setError(t('slotsLoadError'));
      })
      .finally(() => {
        if (!cancelled) setLoading(null);
      });
    return () => { cancelled = true; };
  }, [selectedProvider, selectedDate, selectedService, clinicId]);

  const today = useMemo(() => startOfDay(), []);
  const todayISO = toISODate(today);

  // Visible calendar month (controlled): defaults to the month of the day already
  // chosen (URL restore) and follows the patient's month navigation.
  const visibleMonth = calendarMonth || monthKey(selectedDate || todayISO);

  // #39 — the calendar disables the days the provider cannot work on (clinic
  // holidays, provider vacations, non-working weekdays) so a tap can never
  // dead-end in "لا توجد أوقات متاحة في هذا التاريخ".
  // FAIL-OPEN: a failed probe masks nothing — /api/booking/availability stays the
  // single source of truth for what is actually bookable.
  useEffect(() => {
    if (!clinicId || !selectedProvider) return;
    let cancelled = false;
    setCalendarLoading(true);
    fetch(
      `/api/booking/calendar?clinic_id=${encodeURIComponent(clinicId)}&provider_id=${encodeURIComponent(selectedProvider.id)}&month=${encodeURIComponent(visibleMonth)}`
    )
      .then(async (res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (cancelled || !body || !body.data) return;
        setClosedDays(Array.isArray(body.data.closed_days) ? body.data.closed_days : []);
        setWorkingWeekdays(body.data.schedule_known ? body.data.working_weekdays ?? [] : null);
      })
      .catch(() => {
        // Fail-open — nothing is masked; availability still validates the booking.
      })
      .finally(() => {
        if (!cancelled) setCalendarLoading(false);
      });
    return () => { cancelled = true; };
  }, [clinicId, selectedProvider, visibleMonth]);

  // #39 — land every step at its heading. When a step's content swaps, the page
  // height collapses and mobile Safari clamps the scroll mid-page, which reads
  // as "thrown back to a previous step" even though the state is correct.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  // #39 — restore an in-flight booking from the URL (mobile Safari reloads tabs
  // aggressively; the patient must never re-pick service/provider/date).
  // Staged: service first (its effect loads providers), then provider + date,
  // then the step clamped to ≤ 'time' ('patient'/'confirm' fall back to 'time' —
  // the slot list is loaded there and the final tap is one touch away).
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current) return;
    if (actionParam || appointmentIdParam || tokenParam) {
      restoredRef.current = true; // deep-link lifecycle flows manage their own state
      return;
    }
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const restoreStep = params.get('step') as BookingStep | null;
    const serviceId = params.get('service');
    const providerId = params.get('provider');
    const restoreDate = params.get('date');
    if (!restoreStep && !serviceId && !providerId && !restoreDate) {
      restoredRef.current = true; // fresh visit — nothing to restore
      return;
    }
    if (!services.length) return; // stage 1: wait for the services list
    const service = serviceId ? services.find((s) => s.id === serviceId) ?? null : null;
    if (serviceId && !service) {
      restoredRef.current = true; // stale URL — start fresh
      return;
    }
    if (service && !selectedService) setSelectedService(service);
    if (providerId) {
      if (!providers.length) return; // stage 2: providers arrive after the service
      const provider = providers.find((p) => p.id === providerId) ?? null;
      if (!provider) {
        restoredRef.current = true;
        return;
      }
      if (!selectedProvider) setSelectedProvider(provider);
    }
    if (restoreDate && !selectedDate) setSelectedDate(restoreDate);
    if (restoreStep && restoreStep !== 'service') {
      setStep(restoreStep === 'provider' || restoreStep === 'date' || restoreStep === 'time' ? restoreStep : 'time');
    }
    restoredRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services, providers, selectedService, selectedProvider, selectedDate, actionParam, appointmentIdParam, tokenParam]);

  const selectService = (service: Service) => {
    setSelectedService(service);
    setSelectedProvider(null);
    setSelectedSlot('');
    setStep('provider');
    syncBookingUrl({ service: service.id, provider: null, date: null, time: null, step: 'provider' });
  };

  const selectProvider = (provider: Provider) => {
    setSelectedProvider(provider);
    setSelectedSlot('');
    // Fresh provider → its closures/weekly pattern are unknown again (fail-open).
    setClosedDays([]);
    setWorkingWeekdays(null);
    setCalendarMonth('');
    setStep('date');
    syncBookingUrl({ provider: provider.id, date: null, time: null, step: 'date' });
  };

  const selectDate = (date: string) => {
    // #39 — ROOT CAUSE: iOS native date pickers fire a change event with an
    // EMPTY value (the wheel passes the blank entry / clear affordance).
    // Committing that empty value wiped the date and force-jumped to the time
    // step whose loader then showed "لا توجد أوقات متاحة في هذا التاريخ" — the
    // user reads that as being thrown back to the dates page. Empty commits
    // are ignored.
    if (!date) return;
    setSelectedDate(date);
    setSelectedSlot('');
    setStep('time');
    syncBookingUrl({ date, time: null, step: 'time' });
  };

  const selectSlot = (slot: string) => {
    setSelectedSlot(slot);
    setStep('patient');
    syncBookingUrl({ time: formatTimeApi(slot), step: 'patient' });
  };

  // Shared 12-hour Arabic formatter (single source of truth — lib/time/format).
  // Slot instants carry clinic-local wall clock, so the UTC HH:MM slice IS the
  // clinic time (same convention the old local implementation used).
  const formatTime = (iso: string) => {
    const time = new Date(iso).toISOString().slice(11, 16);
    if (locale !== 'en') return format12h(time);
    const [hours, minutes] = time.split(':').map(Number);
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(2000, 0, 1, hours, minutes)));
  };
  const formatDate = (iso: string) => {
    if (!iso) return iso;
    if (locale !== 'en') return formatArabicDate(iso) || iso;
    const date = new Date(`${iso}T12:00:00`);
    return Number.isNaN(date.getTime()) ? iso : new Intl.DateTimeFormat('en-US', { dateStyle: 'full' }).format(date);
  };

  /** Wire format (24h HH:MM) for the booking API — display stays 12h above. */
  const formatTimeApi = (iso: string) => {
    const d = new Date(iso);
    return `${d.getUTCHours().toString().padStart(2, '0')}:${d.getUTCMinutes().toString().padStart(2, '0')}`;
  };

  const validatePatient = () => {
    if (!patientInfo.name.trim()) return t('nameRequired');
    if (!portalBookingIdentity && patientInfo.phone.trim().length < 7) return t('validPhoneRequired');
    if (patientInfo.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patientInfo.email)) return t('validEmailRequired');
    return null;
  };

  const submitBooking = async () => {
    if (portalIdentityLoading) {
      setError('جارٍ التحقق من حساب البوابة. حاول مرة أخرى بعد لحظات.');
      return;
    }
    const validationError = validatePatient();
    if (validationError) {
      setError(validationError);
      return;
    }
    setLoading('booking');
    setError(null);
    const submittedPatientName = patientInfo.name.trim();
    try {
      const portalLinked = Boolean(portalBookingIdentity);
      const res = await fetch(portalLinked ? '/api/portal/appointments' : '/api/booking', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(portalLinked
          ? {
              provider_id: selectedProvider!.id,
              service_id: selectedService!.id,
              date: selectedDate,
              time: formatTimeApi(selectedSlot),
            }
          : {
              clinic_id: clinicId,
              provider_id: selectedProvider!.id,
              service: selectedService!.name,
              service_id: selectedService!.id,
              date: selectedDate,
              time: formatTimeApi(selectedSlot),
              patient_name: submittedPatientName,
              phone: patientInfo.phone.trim(),
              email: patientInfo.email.trim() || undefined,
            }),
      });
      const body = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          setError(t('slotNoLongerAvailable'));
          // Reload slots
          fetch(`/api/booking/availability?clinic_id=${encodeURIComponent(clinicId)}&provider_id=${encodeURIComponent(selectedProvider!.id)}&date=${encodeURIComponent(selectedDate)}&service_id=${encodeURIComponent(selectedService!.id)}`)
            .then((r) => r.json())
            .then((b) => setSlots(b.data?.slots || []));
          setStep('time');
          setSelectedSlot('');
          syncBookingUrl({ time: null, step: 'time' });
          return;
        }
        throw new Error(body.error || t('bookingFailed'));
      }
      setBookingResult({
        appointment_id: body.data.appointment_id,
        patient_id: portalBookingIdentity?.patient_id ?? body.data.patient_id,
        date: body.data.date,
        time: body.data.time,
        service: body.data.service,
        provider_id: body.data.provider_id,
        patient_name: submittedPatientName,
        status: body.data.status ?? 'tentative',
        booking_token: body.data.booking_token ?? '',
        portal_linked: portalLinked,
      });
      setStep('success');
      setShowReviewModal(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('bookingError'));
    } finally {
      setLoading(null);
    }
  };

  const handleConfirmBooking = async () => {
    if (!bookingResult || !clinicId) return;
    setLifecycleLoading('confirm');
    setLifecycleError(null);
    setLifecycleMessage(null);
    try {
      const res = await fetch('/api/booking/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clinic_id: clinicId,
          appointment_id: bookingResult.appointment_id,
          token: bookingResult.booking_token,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || t('confirmFailed'));
      setBookingResult((prev) => prev ? { ...prev, status: body.data.status } : prev);
      setLifecycleMessage(t('confirmedSuccess'));
    } catch (err) {
      setLifecycleError(err instanceof Error ? err.message : t('confirmError'));
    } finally {
      setLifecycleLoading(null);
    }
  };

  const handleCancelBooking = async () => {
    if (!bookingResult || !clinicId) return;
    setLifecycleLoading('cancel');
    setLifecycleError(null);
    setLifecycleMessage(null);
    try {
      const res = await fetch('/api/booking/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clinic_id: clinicId,
          appointment_id: bookingResult.appointment_id,
          token: bookingResult.booking_token,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'فشل إلغاء الحجز');
      setBookingResult((prev) => prev ? { ...prev, status: body.data.status } : prev);
      setLifecycleMessage(t('cancelledSuccess'));
    } catch (err) {
      setLifecycleError(err instanceof Error ? err.message : t('cancelError'));
    } finally {
      setLifecycleLoading(null);
    }
  };

  const resetBooking = () => {
    setStep('service');
    setSelectedService(null);
    setSelectedProvider(null);
    setSelectedDate('');
    setSelectedSlot('');
    setPatientInfo({ name: '', phone: '', email: '' });
    setBookingResult(null);
    setShowReviewModal(false);
    setCalendarMonth('');
    setClosedDays([]);
    setWorkingWeekdays(null);
    setEmptyDate('');
    setError(null);
    setLifecycleMessage(null);
    setLifecycleError(null);
    syncBookingUrl({ service: null, provider: null, date: null, time: null, step: null });
  };

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl">
        <header className="mb-8 text-center">
          <span className="inline-flex rounded-full bg-cyan-500/15 px-4 py-1 text-sm font-semibold text-cyan-300">
            {t('appointmentBooking')}
          </span>
          <h1 className="mt-4 text-3xl font-semibold text-white sm:text-4xl">{t('title')}</h1>
          <p className="mt-2 text-slate-400">{t('subtitle')}</p>
        </header>

        <div className="rounded-[2rem] border border-slate-800 bg-slate-900/80 p-4 shadow-xl shadow-slate-950/30 sm:p-8">
          {deepLinkState.status === 'processing' && (
            <div className="flex items-center justify-center gap-3 py-12 text-slate-400" role="status">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-500 border-t-transparent" />
              {t('processing')}
            </div>
          )}

          {deepLinkState.status === 'done' && (
            <div className="py-12 text-center">
              <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 text-3xl text-emerald-400">✓</div>
              <h2 className="text-2xl font-semibold text-white">{deepLinkState.message}</h2>
              <Link
                href={clinic.status === 'ready' ? `/${clinic.clinic.slug}` : '/'}
                className="mt-8 inline-flex items-center justify-center rounded-full bg-cyan-500 px-6 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-400"
              >
                {t('returnClinic')}
              </Link>
            </div>
          )}

          {deepLinkState.status === 'error' && (
            <div className="py-12 text-center">
              <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-red-500/15 text-3xl text-red-400">✕</div>
              <h2 className="text-2xl font-semibold text-white">{t('operationFailed')}</h2>
              <p className="mt-2 text-slate-400">{deepLinkState.message}</p>
              <Link href="/" className="mt-8 inline-flex items-center justify-center rounded-full bg-cyan-500 px-6 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-400">
                {t('home')}
              </Link>
            </div>
          )}

          {deepLinkState.status === 'idle' && clinic.status === 'loading' && (
            <div className="flex items-center justify-center gap-3 py-12 text-slate-400" role="status">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-500 border-t-transparent" />
              {t('loadingClinic')}
            </div>
          )}

          {clinic.status === 'not-found' && (
            <div className="py-12 text-center">
              <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-red-500/15 text-3xl text-red-400">✕</div>
              <h2 className="text-2xl font-semibold text-white">{t('clinicNotFound')}</h2>
              <p className="mt-2 text-slate-400">{t('clinicNotFoundDetails')}</p>
              <Link href="/" className="mt-8 inline-flex items-center justify-center rounded-full bg-cyan-500 px-6 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-400">
                {t('home')}
              </Link>
            </div>
          )}

          {clinic.status === 'ready' && step === 'success' && bookingResult ? (
            <div className="text-center">
              <BookingConfirmationCard
                appointmentId={bookingResult.appointment_id}
                serviceName={bookingResult.service}
                appointmentDate={`${formatDate(bookingResult.date)} — ${bookingResult.time}`}
                patientName={bookingResult.patient_name}
                appointmentStatus={bookingResult.status}
                clinicName={clinic.clinic.name}
                clinicPhone={clinic.clinic.phone}
              />
              <EnablePushNotifications clinicId={clinic.clinic.id} appointmentId={bookingResult.appointment_id} />
              <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950/60 p-5 text-right">
                <Row
                  label={t('status')}
                  value={['tentative', 'pending', 'pending_confirmation'].includes(bookingResult.status)
                    ? t('pending')
                    : bookingResult.status === 'confirmed'
                      ? t('confirmed')
                      : bookingResult.status === 'cancelled'
                        ? t('cancelled')
                        : bookingResult.status}
                />
              </div>
              {bookingResult.portal_linked && (
                <Link
                  href="/portal"
                  className="mt-4 inline-flex rounded-full bg-emerald-500 px-5 py-3 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  عرض الموعد في بوابة المراجع
                </Link>
              )}

              {lifecycleMessage && (
                <div role="status" className="mt-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
                  {lifecycleMessage}
                </div>
              )}
              {lifecycleError && (
                <div role="alert" className="mt-4 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                  {lifecycleError}
                </div>
              )}

              <div className="mt-6 flex flex-col gap-3">
                {!bookingResult.portal_linked && (
                  <GoogleSignInButton
                    label={t('googleSignIn')}
                    clinicId={clinic.clinic.id}
                    appointmentId={bookingResult.appointment_id}
                  />
                )}
                <button
                  type="button"
                  onClick={() => setShowReviewModal(true)}
                  className="rounded-full border border-slate-700 px-5 py-3 text-sm font-semibold text-slate-200 hover:border-cyan-500/60"
                >
                  {t('rateBooking')}
                </button>
              </div>

              {!bookingResult.portal_linked && bookingResult.status === 'tentative' && (
                <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                  <button
                    onClick={handleConfirmBooking}
                    disabled={lifecycleLoading !== null}
                    className="flex-1 rounded-full bg-cyan-500 px-6 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60"
                  >
                    {lifecycleLoading === 'confirm' ? t('confirming') : t('confirm')}
                  </button>
                  <button
                    onClick={handleCancelBooking}
                    disabled={lifecycleLoading !== null}
                    className="flex-1 rounded-full border border-red-500/50 px-6 py-3 text-sm font-semibold text-red-300 hover:border-red-400 hover:bg-red-500/10 disabled:opacity-60"
                  >
                    {lifecycleLoading === 'cancel' ? t('cancelling') : t('cancel')}
                  </button>
                </div>
              )}

              {!bookingResult.portal_linked && bookingResult.status === 'confirmed' && (
                <button
                  onClick={handleCancelBooking}
                  disabled={lifecycleLoading !== null}
                  className="mt-6 w-full rounded-full border border-red-500/50 px-6 py-3 text-sm font-semibold text-red-300 hover:border-red-400 hover:bg-red-500/10 disabled:opacity-60"
                >
                  {lifecycleLoading === 'cancel' ? t('cancelling') : t('cancel')}
                </button>
              )}

              {/* Clinic location — directions card (map coords set by the owner in clinic-setup). */}
              {clinic.clinic.latitude != null && clinic.clinic.longitude != null && (
                <div className="mt-6 rounded-2xl border border-slate-800 bg-slate-950/60 p-5">
                  <h3 className="mb-2 text-sm font-bold text-white">📍 {t('clinicLocation')}</h3>
                  {clinic.clinic.address && <p className="mb-4 text-sm text-slate-400">{clinic.clinic.address}</p>}
                  <div className="flex flex-wrap justify-center gap-3">
                    <a
                      href={`https://www.google.com/maps?q=${clinic.clinic.latitude},${clinic.clinic.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-full bg-cyan-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-cyan-400"
                    >
                      🗺️ {t('directions')}
                    </a>
                    {clinic.clinic.phone && (
                      <a
                        href={`tel:${clinic.clinic.phone}`}
                        dir="ltr"
                        className="rounded-full border border-slate-700 px-5 py-2.5 text-sm font-semibold text-slate-200 hover:border-cyan-500/60"
                      >
                        📞 {clinic.clinic.phone}
                      </a>
                    )}
                  </div>
                </div>
              )}

              <button type="button" onClick={resetBooking} className="mt-8 inline-flex min-h-[44px] items-center justify-center rounded-full bg-cyan-500 px-6 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-400">
                {t('anotherAppointment')}
              </button>

              {/* العودة لصفحة العيادة العامة (وليس الرئيسية) — نفس مسار شريط الدعاية */}
              <p className="mt-4">
                <Link
                  href={clinic.status === 'ready' ? `/${clinic.clinic.slug}` : '/'}
                  className="text-sm text-cyan-300 underline-offset-4 hover:text-cyan-200 hover:underline"
                >
                  {t('returnClinic')}
                </Link>
              </p>

              {/* Phase 3a — post-booking review prompt (display only). */}
              {clinic.status === 'ready' && (
                <ReviewPromptModal
                  open={showReviewModal}
                  clinicSlug={clinic.clinic.slug}
                  source="form"
                  patientName={bookingResult?.patient_name ?? patientInfo.name}
                  showReviewerCategory={clinic.clinic.activity_type === 'imaging_center'}
                  onClose={() => {
                    setShowReviewModal(false);
                  }}
                />
              )}
            </div>
          ) : clinic.status === 'ready' ? (
            <>
              {/* Step indicator */}
              <div className="mb-6 flex flex-wrap items-center gap-2" aria-label={t('progress')}>
                {(['service', 'provider', 'date', 'time', 'patient', 'confirm'] as const).map((key, i) => {
                  const label = t(`steps.${key}`);
                  const stepOrder: BookingStep[] = ['service', 'provider', 'date', 'time', 'patient', 'confirm'];
                  const currentIndex = stepOrder.indexOf(step);
                  const isActive = i <= currentIndex;
                  return (
                    <span key={label} className={`rounded-full px-3 py-1 text-xs font-semibold ${isActive ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-400'}`}>
                      {i + 1}. {label}
                    </span>
                  );
                })}
              </div>

              {error && (
                <div role="alert" className="mb-5 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                  {error}
                </div>
              )}

              {/* Step 1: Service */}
              {step === 'service' && (
                <section aria-labelledby="service-heading">
                  <h2 id="service-heading" className="text-xl font-semibold text-white">{t('chooseService')}</h2>
                  {loading === 'services' ? (
                    <Loading text={t('loadingServices')} />
                  ) : services.length === 0 ? (
                    <Empty text={t('noServices')} />
                  ) : (
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      {services.map((service) => (
                        <button
                          key={service.id}
                          type="button"
                          onClick={() => selectService(service)}
                          className="min-h-[44px] touch-manipulation select-none rounded-2xl border border-slate-800 bg-slate-950/60 p-4 text-left transition hover:border-cyan-500/70 hover:bg-slate-900 active:border-cyan-400/70"
                        >
                          <p className="font-semibold text-white">{service.name}</p>
                          {service.description && <p className="mt-1 text-sm text-slate-400">{service.description}</p>}
                          <p className="mt-2 text-sm text-cyan-300">
                            {service.duration_minutes} {t('durationMinutes')}{dashedPrice(service.price)}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Step 2: Provider */}
              {step === 'provider' && (
                <section aria-labelledby="provider-heading">
                  <h2 id="provider-heading" className="text-xl font-semibold text-white">{t('chooseProvider')}</h2>
                  {loading === 'providers' ? (
                    <Loading text={t('loadingProviders')} />
                  ) : providers.length === 0 ? (
                    <Empty text={t('noProviders')} />
                  ) : (
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      {providers.map((provider) => (
                        <button
                          key={provider.id}
                          type="button"
                          onClick={() => selectProvider(provider)}
                          className="min-h-[44px] touch-manipulation select-none rounded-2xl border border-slate-800 bg-slate-950/60 p-4 text-left transition hover:border-cyan-500/70 hover:bg-slate-900 active:border-cyan-400/70"
                        >
                          <p className="font-semibold text-white">{provider.name}</p>
                          {provider.title && <p className="mt-1 text-sm text-slate-400">{provider.title}</p>}
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Step 3: Date — custom RTL calendar (#39). The native
                  `<input type="date">` showed no placeholder and its picker never
                  opened on iOS Chrome/Safari, leaving the patient stuck here. */}
              {step === 'date' && (
                <section aria-labelledby="date-heading">
                  <h2 id="date-heading" className="text-xl font-semibold text-white">{t('chooseDate')}</h2>
                  <DatePicker
                    value={selectedDate}
                    onChange={selectDate}
                    closedDays={closedDays}
                    workingWeekdays={workingWeekdays}
                    month={visibleMonth}
                    onMonthChange={setCalendarMonth}
                    loading={calendarLoading}
                    hint={!calendarLoading && emptyDate ? t('emptyDate', { date: formatDate(emptyDate) }) : null}
                  />
                </section>
              )}

              {/* Step 4: Time */}
              {step === 'time' && (
                <section aria-labelledby="time-heading">
                  <h2 id="time-heading" className="text-xl font-semibold text-white">{t('chooseTime')}</h2>
                  <p className="mt-1 text-sm text-slate-400">{t('selectedDate', { date: formatDate(selectedDate) })}</p>
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={() => setStep('date')}
                      className="min-h-[44px] touch-manipulation rounded-full border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 transition hover:border-cyan-500/70 hover:text-cyan-200"
                    >
                      ↩ {t('changeDate')}
                    </button>
                  </div>
                  {loading === 'slots' ? (
                    <Loading text={t('loadingSlots')} />
                  ) : slots.length === 0 ? (
                    <Empty text={t('noSlots')} />
                  ) : (
                    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 md:grid-cols-4">
                      {slots.map((slot) => (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => selectSlot(slot)}
                          className="min-h-[48px] touch-manipulation select-none rounded-2xl border border-slate-800 bg-slate-950/60 px-4 py-3 text-center transition hover:border-cyan-500/70 hover:bg-slate-900 active:border-cyan-400/70 active:bg-cyan-500/10"
                        >
                          {formatTime(slot)}
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Step 5: Patient */}
              {step === 'patient' && (
                <section aria-labelledby="patient-heading">
                  <h2 id="patient-heading" className="text-xl font-semibold text-white">{t('yourDetails')}</h2>
                  <div className="mt-4 space-y-4">
                    {portalIdentityLoading && (
                      <p role="status" className="text-sm text-slate-400">جارٍ التحقق من حساب بوابة المراجع…</p>
                    )}
                    {portalIdentityError && (
                      <p role="status" className="text-sm text-amber-300">{portalIdentityError}</p>
                    )}
                    {portalProfileNotice && (
                      <p role="status" className="text-sm text-amber-300">{portalProfileNotice}</p>
                    )}
                    <div>
                      <label htmlFor="patient-name" className="block text-sm font-medium text-slate-300">{t('fullName')}</label>
                      <input
                        id="patient-name"
                        name="patient_name"
                        type="text"
                        value={patientInfo.name}
                        onChange={(e) => setPatientInfo((p) => ({ ...p, name: e.target.value }))}
                        placeholder={t('nameExample')}
                        autoComplete="name"
                        className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-950 px-4 py-3 text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="patient-phone" className="block text-sm font-medium text-slate-300">{t('phone')}</label>
                      <input
                        id="patient-phone"
                        type="tel"
                        value={patientInfo.phone}
                        onChange={(e) => setPatientInfo((p) => ({ ...p, phone: e.target.value }))}
                        placeholder={t('phoneExample')}
                        autoComplete="tel"
                        inputMode="tel"
                        dir="ltr"
                        className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-950 px-4 py-3 text-right text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                        required={!portalBookingIdentity}
                      />
                    </div>
                    <div>
                      <label htmlFor="patient-email" className="block text-sm font-medium text-slate-300">{t('emailOptional')}</label>
                      <input
                        id="patient-email"
                        type="email"
                        value={patientInfo.email}
                        onChange={(e) => setPatientInfo((p) => ({ ...p, email: e.target.value }))}
                        placeholder="example@mail.com"
                        autoComplete="email"
                        inputMode="email"
                        dir="ltr"
                        className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-950 px-4 py-3 text-right text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <button
                    onClick={() => { setError(null); setStep('confirm'); }}
                    disabled={portalIdentityLoading}
                    className="mt-6 w-full rounded-full bg-cyan-500 px-6 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-400"
                  >
                    {portalIdentityLoading ? 'جارٍ التحقق…' : t('continueConfirm')}
                  </button>
                </section>
              )}

              {/* Step 6: Confirm */}
              {step === 'confirm' && (
                <section aria-labelledby="confirm-heading">
                  <h2 id="confirm-heading" className="text-xl font-semibold text-white">{t('confirm')}</h2>
                  <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950/60 p-5">
                    <Row label={t('service')} value={selectedService?.name || ''} />
                    <Row label={t('provider')} value={selectedProvider?.name || ''} />
                    <Row label={t('date')} value={formatDate(selectedDate)} />
                    <Row label={t('time')} value={formatTime(selectedSlot)} />
                    <Row label={t('patient')} value={patientInfo.name} />
                    <Row label={t('phone')} value={patientInfo.phone} />
                  </div>
                  <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                    <button
                      onClick={submitBooking}
                      disabled={loading === 'booking'}
                      className="flex-1 rounded-full bg-cyan-500 px-6 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60"
                    >
                      {loading === 'booking' ? t('confirming') : t('confirm')}
                    </button>
                    <button
                      onClick={() => setStep('patient')}
                      className="flex-1 rounded-full border border-slate-700 px-6 py-3 text-sm font-semibold text-slate-300 hover:border-slate-500"
                    >
                      {t('back')}
                    </button>
                  </div>
                </section>
              )}
            </>
          ) : null}
        </div>

        <p className="mt-6 text-center text-xs text-slate-500">
          <Link href={clinic.status === 'ready' ? `/${clinic.clinic.slug}` : '/'} className="hover:text-slate-300">
            {clinic.status === 'ready' ? t('returnClinic') : t('home')}
          </Link>
        </p>
      </div>
    </main>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between border-b border-slate-800/60 py-2 last:border-0">
      <span className="text-sm text-slate-400">{label}</span>
      <span className="text-sm font-semibold text-slate-200">{value}</span>
    </div>
  );
}

function Loading({ text }: { text: string }) {
  return (
    <div className="mt-6 flex items-center justify-center gap-3 rounded-2xl border border-slate-800 bg-slate-950/40 px-4 py-8 text-slate-400" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-500 border-t-transparent" />
      {text}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="mt-6 rounded-2xl border border-dashed border-slate-700 px-4 py-8 text-center text-slate-400">
      {text}
    </div>
  );
}

function dashedPrice(price: number | null): string {
  return price != null ? ` • ${price} ر.س` : '';
}

export default function BookingPage() {
  const t = useTranslations('booking');
  return (
    <Suspense fallback={
      <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100">
        <div className="mx-auto max-w-3xl text-center text-slate-400">{t('loadingPage')}</div>
      </main>
    }>
      <BookingForm />
    </Suspense>
  );
}
