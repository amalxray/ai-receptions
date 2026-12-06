'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useLocale, useTranslations } from 'next-intl';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, GripVertical, Pencil } from 'lucide-react';
import DashboardSection from '@/components/dashboard/DashboardSection';
import EmptyState from '@/components/dashboard/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import StatusPill from '@/components/dashboard/StatusPill';
import ConfirmDialog from '@/components/dashboard/ConfirmDialog';
import WaitlistManager from '@/components/dashboard/clinic/WaitlistManager';
import { useSubscriptionExpired } from '@/components/dashboard/SubscriptionBanner';
import { calculateNoShowRisk, type NoShowPatientHistoryItem } from '@/lib/services/noShowPredictor';
import { supabase } from '@/lib/supabase';
import { useClinicContext } from '@/lib/useClinicContext';
import { getWeekDays, localIsoDate, mondayIndex, type WeekDay } from '@/lib/calendar/weeks';

type Appointment = {
  id: number;
  patient_id?: string | null;
  patient_name: string;
  service: string;
  appointment_date: string;
  appointment_time: string;
  scheduled_at?: string | null;
  created_at?: string | null;
  status: string;
  provider_id?: string | null;
  provider_name?: string | null;
};

type PatientHistoryRecord = NoShowPatientHistoryItem & { patient_id: string };

type ViewMode = 'week' | 'day';

const statusToneMap: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  confirmed: 'success',
  scheduled: 'neutral',
  pending: 'warning',
  cancelled: 'danger',
  completed: 'success',
  no_show: 'danger',
};

function formatAppointmentTime(value: string, locale: string): string {
  const [hour, minute] = value.slice(0, 5).split(':').map(Number);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return value;
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

function getAppointmentInstant(appointment: Appointment): number | null {
  if (appointment.scheduled_at) {
    const scheduledAt = Date.parse(appointment.scheduled_at);
    if (!Number.isNaN(scheduledAt)) return scheduledAt;
  }

  const time = appointment.appointment_time.slice(0, 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(appointment.appointment_date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return null;
  }
  const scheduledAt = Date.parse(`${appointment.appointment_date}T${time}:00`);
  return Number.isNaN(scheduledAt) ? null : scheduledAt;
}

// Accent palette for each weekday card (medical + calm + modern).
const dayAccents = [
  { ring: 'border-sky-500/30', grad: 'from-sky-500/20 to-blue-500/5', text: 'text-sky-300', badge: 'bg-sky-500/20 text-sky-100 border-sky-400/40', dot: 'bg-sky-400' },
  { ring: 'border-cyan-500/30', grad: 'from-cyan-500/20 to-teal-500/5', text: 'text-cyan-300', badge: 'bg-cyan-500/20 text-cyan-100 border-cyan-400/40', dot: 'bg-cyan-400' },
  { ring: 'border-teal-500/30', grad: 'from-teal-500/20 to-emerald-500/5', text: 'text-teal-300', badge: 'bg-teal-500/20 text-teal-100 border-teal-400/40', dot: 'bg-teal-400' },
  { ring: 'border-emerald-500/30', grad: 'from-emerald-500/20 to-green-500/5', text: 'text-emerald-300', badge: 'bg-emerald-500/20 text-emerald-100 border-emerald-400/40', dot: 'bg-emerald-400' },
  { ring: 'border-indigo-500/30', grad: 'from-indigo-500/20 to-violet-500/5', text: 'text-indigo-300', badge: 'bg-indigo-500/20 text-indigo-100 border-indigo-400/40', dot: 'bg-indigo-400' },
  { ring: 'border-violet-500/30', grad: 'from-violet-500/20 to-purple-500/5', text: 'text-violet-300', badge: 'bg-violet-500/20 text-violet-100 border-violet-400/40', dot: 'bg-violet-400' },
  { ring: 'border-rose-500/30', grad: 'from-rose-500/20 to-pink-500/5', text: 'text-rose-300', badge: 'bg-rose-500/20 text-rose-100 border-rose-400/40', dot: 'bg-rose-400' },
];

export default function AppointmentsPage() {
  const locale = useLocale();
  const t = useTranslations('dashboard');
  const dayNames = useMemo(
    () => Array.from({ length: 7 }, (_, index) => new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(new Date(2024, 0, index + 1))),
    [locale]
  );
  const monthNames = useMemo(
    () => Array.from({ length: 12 }, (_, index) => new Intl.DateTimeFormat(locale, { month: 'long' }).format(new Date(2024, index, 1))),
    [locale]
  );
  const appointmentStatus = (status: string) => {
    const key: Record<string, string> = {
      confirmed: 'confirmed', scheduled: 'scheduled', pending: 'pending', completed: 'completed',
      cancelled: 'cancelled', no_show: 'noShow',
    };
    return key[status] ? t(`appointmentsPage.${key[status]}`) : status;
  };
  const { clinicId, authHeaders, loading: clinicLoading, error: clinicError } = useClinicContext();
  const subscriptionExpired = useSubscriptionExpired() === true;
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [patientHistory, setPatientHistory] = useState<PatientHistoryRecord[]>([]);
  const [patientHistoryReady, setPatientHistoryReady] = useState(false);
  const [patientHistoryError, setPatientHistoryError] = useState<string | null>(null);
  const [patients, setPatients] = useState<{ id: string; name: string }[]>([]);
  const [patientsLoading, setPatientsLoading] = useState(false);
  const [patientsError, setPatientsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>('week');
  // STEP 14E — week navigation offset (0 = current week, -1 = previous, 1 = next).
  const [weekOffset, setWeekOffset] = useState(0);
  // -1 means "auto": in day view, the currently displayed day follows the actual
  // weekday index of today inside whatever week is displayed.
  const [selectedDayIndex, setSelectedDayIndex] = useState(-1);
  // HTML5 drag & drop is unreliable with touch input; on coarse-pointer devices
  // the drag affordance is hidden and rescheduling goes through the existing
  // touch-friendly panel — same /api/appointments/reschedule path.
  const [isTouchDevice, setIsTouchDevice] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches,
  );
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formState, setFormState] = useState({ patient_id: '', service: '', appointment_date: '', appointment_time: '09:00', status: 'scheduled' });
  const [services, setServices] = useState<{ id: string; name: string }[]>([]);
  const [servicesLoading, setServicesLoading] = useState(false);
  const [dropSavingId, setDropSavingId] = useState<number | null>(null);
  /** Page-level feedback banner (drag & drop AND create/reschedule share it). */
  const [dropFeedback, setDropFeedback] = useState<{ tone: 'success' | 'warning' | 'error'; message: string } | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<{ appointment: Appointment; status: string; label: string } | null>(null);
  const [confirmPending, setConfirmPending] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleSlots, setRescheduleSlots] = useState<string[]>([]);
  const [rescheduleLoading, setRescheduleLoading] = useState(false);
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [rescheduleSaving, setRescheduleSaving] = useState(false);
  const displayError = clinicError ?? error;
  // B52-B — the edit panel needs a provider list: rescheduling an appointment
  // that has no provider (walk-in / legacy row) previously asked availability for
  // `appointment.id` as if it were a provider id, so the slot list could never
  // load. The receptionist now picks the doctor explicitly.
  const [providers, setProviders] = useState<{ id: string; name: string; title?: string | null }[]>([]);
  const [providersLoading, setProvidersLoading] = useState(false);
  const [rescheduleProviderId, setRescheduleProviderId] = useState('');

  async function loadAppointments(id: string) {
    setLoading(true);
    setError(null);
    try {
      const headers = await authHeaders();
      const appointmentsResponse = await fetch(`/api/appointments?clinic_id=${encodeURIComponent(id)}`, { headers });
      if (!appointmentsResponse.ok) throw new Error('Appointments API unavailable');
      const appointmentPayload = await appointmentsResponse.json();
      const appointmentData = Array.isArray(appointmentPayload?.data) ? appointmentPayload.data : Array.isArray(appointmentPayload) ? appointmentPayload : [];
      setAppointments(appointmentData as Appointment[]);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : t('appointmentsPage.unknownError'));
    } finally {
      setLoading(false);
    }
  }

  async function loadPatients(id: string) {
    setPatientsLoading(true);
    setPatientsError(null);
    try {
      const headers = await authHeaders();
      const response = await fetch(`/api/patients?clinic_id=${encodeURIComponent(id)}`, { headers });
      if (!response.ok) throw new Error('Patients API unavailable');
      const payload = await response.json();
      const rows = Array.isArray(payload) ? payload : [];
      setPatients(rows.map((patient: any) => ({ id: patient.id, name: patient.name })));
    } catch (caughtError) {
      setPatients([]);
      setPatientsError(caughtError instanceof Error ? caughtError.message : t('appointmentsPage.loadPatientsError'));
    } finally {
      setPatientsLoading(false);
    }
  }

  useEffect(() => {
    if (clinicLoading) {
      setLoading(true);
      return;
    }
    if (!clinicId) {
      setError(null);
      setLoading(false);
      return;
    }
    void loadAppointments(clinicId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinicLoading, clinicId]);

  useEffect(() => {
    let cancelled = false;
    const patientIds = Array.from(new Set(
      appointments.map((appointment) => appointment.patient_id).filter((id): id is string => Boolean(id)),
    ));

    setPatientHistory([]);
    setPatientHistoryError(null);
    setPatientHistoryReady(false);
    if (!clinicId || patientIds.length === 0) {
      setPatientHistoryReady(true);
      return () => {
        cancelled = true;
      };
    }

    async function loadPatientHistory() {
      const history: PatientHistoryRecord[] = [];
      const pageSize = 1000;
      try {
        for (let offset = 0; ; offset += pageSize) {
          const { data, error: historyQueryError } = await supabase
            .from('appointments')
            .select('patient_id, status, appointment_date, scheduled_at')
            .eq('clinic_id', clinicId)
            .in('patient_id', patientIds)
            .in('status', ['no_show', 'cancelled', 'canceled'])
            .lte('appointment_date', localIsoDate(new Date()))
            .is('deleted_at', null)
            .order('appointment_date', { ascending: false })
            .range(offset, offset + pageSize - 1);
          if (historyQueryError) throw historyQueryError;

          const page = (data ?? []) as PatientHistoryRecord[];
          history.push(...page);
          if (page.length < pageSize || cancelled) break;
        }
        if (!cancelled) setPatientHistory(history);
      } catch {
        if (!cancelled) {
          setPatientHistoryError('تعذر تحميل سجل المواعيد السابق؛ أُخفيت شارات المخاطر لتجنب عرض تقدير غير موثوق.');
        }
      } finally {
        if (!cancelled) setPatientHistoryReady(true);
      }
    }

    void loadPatientHistory();
    return () => {
      cancelled = true;
    };
  }, [appointments, clinicId]);

  useEffect(() => {
    if (!isFormOpen || clinicLoading || !clinicId) return;
    void loadPatients(clinicId);
    void loadServices(clinicId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFormOpen, clinicLoading, clinicId]);

  // Touch detection (STEP 14E): react to pointer-type changes (e.g. hybrid
  // laptops with touch screens) instead of assuming desktop at mount time.
  useEffect(() => {
    const media = window.matchMedia('(pointer: coarse)');
    const update = () => setIsTouchDevice(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  // Load the clinic's real services (same public endpoint used by the booking flow).
  // No hardcoded fallback service — if none exist, the form shows a clear state.
  async function loadServices(id: string) {
    setServicesLoading(true);
    try {
      const response = await fetch(`/api/booking/services?clinic_id=${encodeURIComponent(id)}`);
      if (!response.ok) throw new Error('Services API unavailable');
      const payload = await response.json();
      const list = Array.isArray(payload?.data?.services) ? payload.data.services : [];
      setServices(
        list
          .filter((service: any) => service && typeof service.name === 'string' && service.name.trim())
          .map((service: any) => ({ id: String(service.id ?? service.name), name: service.name })),
      );
    } catch {
      setServices([]);
    } finally {
      setServicesLoading(false);
    }
  }

  // STEP 14E — week/day calendar derived from local-date helpers (Monday-first).
  // Day keys use the LOCAL calendar date (never toISOString().slice) so the
  // column matching stays correct for clinics whose timezone is ahead of UTC.
  const { days, todayIsoStr, currentWeekdayIndex } = useMemo(() => {
    const today = new Date();
    return {
      days: getWeekDays(weekOffset, today),
      todayIsoStr: localIsoDate(today),
      currentWeekdayIndex: mondayIndex(today),
    };
  }, [weekOffset]);

  const columns = useMemo(
    () => days.map((day) => ({ ...day, items: appointments.filter((item) => item.appointment_date === day.isoDate) })),
    [days, appointments],
  );

  const noShowRiskByAppointmentId = useMemo(() => {
    const risks = new Map<string, ReturnType<typeof calculateNoShowRisk>>();
    if (!patientHistoryReady || patientHistoryError) return risks;

    const historyByPatientId = new Map<string, NoShowPatientHistoryItem[]>();
    for (const historyItem of patientHistory) {
      const items = historyByPatientId.get(historyItem.patient_id) ?? [];
      items.push(historyItem);
      historyByPatientId.set(historyItem.patient_id, items);
    }

    const now = Date.now();
    for (const appointment of appointments) {
      const status = appointment.status.toLowerCase();
      const scheduledAt = getAppointmentInstant(appointment);
      if (
        !appointment.patient_id
        || scheduledAt === null
        || scheduledAt <= now
        || ['cancelled', 'canceled', 'completed', 'no_show'].includes(status)
      ) {
        continue;
      }

      risks.set(String(appointment.id), calculateNoShowRisk(
        appointment,
        historyByPatientId.get(appointment.patient_id) ?? [],
      ));
    }
    return risks;
  }, [appointments, patientHistory, patientHistoryError, patientHistoryReady]);

  const effectiveDayIndex = selectedDayIndex === -1 ? currentWeekdayIndex : selectedDayIndex;
  const headers = view === 'week' ? columns : [columns[effectiveDayIndex]];

  function formatWeekLabel(list: WeekDay[]): string {
    const parse = (iso: string) => {
      const [year, month, day] = iso.split('-').map(Number);
      return { year, month, day };
    };
    const first = parse(list[0].isoDate);
    const last = parse(list[6].isoDate);
    if (first.month === last.month) return `${first.day} – ${last.day} ${monthNames[first.month - 1]} ${first.year}`;
    return `${first.day} ${monthNames[first.month - 1]} – ${last.day} ${monthNames[last.month - 1]} ${last.year}`;
  }

  function formatDayLabel(day: WeekDay): string {
    const [year, month, dayOfMonth] = day.isoDate.split('-').map(Number);
    return `${dayNames[day.dayIndex]} ${dayOfMonth} ${monthNames[month - 1]} ${year}`;
  }

  const calendarLabel = view === 'week' ? formatWeekLabel(days) : formatDayLabel(days[effectiveDayIndex]);

  const gridClasses = view === 'week'
    ? 'flex snap-x snap-mandatory gap-4 overflow-x-auto pb-4 xl:grid xl:grid-cols-2 xl:gap-4 xl:overflow-visible'
    : 'flex items-start justify-center gap-4 overflow-x-auto pb-4';

  function moveWeek(delta: number) {
    setWeekOffset((current) => current + delta);
  }

  function goToToday() {
    setWeekOffset(0);
    setSelectedDayIndex(-1);
  }

  function moveDay(delta: number) {
    const next = effectiveDayIndex + delta;
    if (next < 0) {
      setWeekOffset((current) => current - 1);
      setSelectedDayIndex(6);
    } else if (next > 6) {
      setWeekOffset((current) => current + 1);
      setSelectedDayIndex(0);
    } else {
      setSelectedDayIndex(next);
    }
  }

  async function handleCreateAppointment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!clinicId || subscriptionExpired) return;
    setSubmitting(true);
    setDropFeedback(null);
    try {
      const auth = await authHeaders();
      const response = await fetch('/api/appointments', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...auth },
        body: JSON.stringify({
          clinic_id: clinicId,
          patient_id: formState.patient_id || null,
          service: formState.service.trim(),
          appointment_date: formState.appointment_date,
          // B23 — the time MUST travel with the request: without it the row was
          // stored with scheduled_at = NULL and every appointment rendered 09:00.
          appointment_time: formState.appointment_time,
          duration_minutes: 30,
          provider_id: null,
          status: formState.status,
        }),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        throw new Error(failure?.error && typeof failure.error === 'string' ? failure.error : 'Unable to create appointment');
      }
      const createdPayload = await response.json();
      const created = createdPayload?.data ?? createdPayload;
      const patientName = patients.find((patient) => patient.id === formState.patient_id)?.name ?? t('appointmentsPage.patientWithoutName');
      setAppointments((current) => [{
        id: created?.id ?? Date.now(),
        patient_name: patientName,
        service: created?.service ?? formState.service,
        appointment_date: created?.appointment_date ?? formState.appointment_date,
        appointment_time: created?.appointment_time ?? formState.appointment_time,
        status: created?.status ?? formState.status,
        provider_name: created?.provider_name ?? null,
      }, ...current]);
      setDropFeedback({
        tone: 'success',
        message: t('appointmentsPage.appointmentCreated', { patient: patientName, date: formState.appointment_date, time: formatAppointmentTime(formState.appointment_time, locale) }),
      });
      setIsFormOpen(false);
      setFormState({ patient_id: '', service: '', appointment_date: '', appointment_time: '09:00', status: 'scheduled' });
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : t('appointmentsPage.appointmentError'));
    } finally {
      setSubmitting(false);
    }
  }

  async function loadProviderOptions() {
    if (!clinicId || providersLoading) return;
    setProvidersLoading(true);
    try {
      const auth = await authHeaders();
      const response = await fetch(`/api/clinic/providers?clinic_id=${encodeURIComponent(clinicId)}`, { headers: auth });
      const payload = await response.json().catch(() => null);
      const rows = Array.isArray(payload?.data) ? payload.data : [];
      setProviders(rows.map((provider: any) => ({ id: provider.id, name: provider.name, title: provider.title ?? null })));
    } catch {
      // Non-fatal: the select stays empty and the panel explains what to do.
    } finally {
      setProvidersLoading(false);
    }
  }

  async function openReschedule(appointment: Appointment) {
    setRescheduleTarget(appointment);
    setRescheduleProviderId(appointment.provider_id ? String(appointment.provider_id) : '');
    setRescheduleDate('');
    setRescheduleSlots([]);
    setRescheduleError(null);
    if (providers.length === 0) void loadProviderOptions();
  }

  async function loadRescheduleSlots() {
    if (!rescheduleTarget || !clinicId || !rescheduleDate) return;
    // B52 — never invent a provider id. Without a doctor the only honest answer
    // is to ask for one (previously the appointment id was used instead, so the
    // availability call always failed for walk-in rows).
    if (!rescheduleProviderId) {
      setRescheduleSlots([]);
      setRescheduleError(t('appointmentsPage.providerAndAvailability'));
      return;
    }
    setRescheduleLoading(true);
    setRescheduleError(null);
    setRescheduleSlots([]);
    try {
      const auth = await authHeaders();
      const res = await fetch(`/api/booking/availability?clinic_id=${encodeURIComponent(clinicId)}&provider_id=${encodeURIComponent(rescheduleProviderId)}&date=${encodeURIComponent(rescheduleDate)}`, { headers: auth });
      const body = await res.json();
      setRescheduleSlots(Array.isArray(body?.data?.slots) ? body.data.slots : []);
    } catch (e) {
      setRescheduleError(e instanceof Error ? e.message : t('appointmentsPage.rescheduleFailed'));
    } finally {
      setRescheduleLoading(false);
    }
  }

  async function confirmReschedule(slot: string) {
    if (!rescheduleTarget || !clinicId || !rescheduleDate) return;
    if (!rescheduleProviderId) {
      setRescheduleError(t('appointmentsPage.providerRequired'));
      return;
    }
    setRescheduleSaving(true);
    setRescheduleError(null);
    try {
      const auth = await authHeaders();
      const time = slot.slice(11, 16);
      const res = await fetch(`/api/appointments/reschedule?clinic_id=${encodeURIComponent(clinicId)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...auth },
        body: JSON.stringify({
          appointment_id: String(rescheduleTarget.id),
          date: rescheduleDate,
          time,
          provider_id: rescheduleProviderId,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || t('appointmentsPage.rescheduleFailed'));
      const updated = body?.data ?? {};
      const providerName = providers.find((provider) => provider.id === rescheduleProviderId)?.name ?? null;
      setAppointments((current) => current.map((a) => a.id === rescheduleTarget.id
        ? { ...a, ...updated, appointment_date: rescheduleDate, appointment_time: time, provider_id: rescheduleProviderId, provider_name: providerName }
        : a));
      setDropFeedback({ tone: 'success', message: t('appointmentsPage.appointmentRescheduled', { patient: rescheduleTarget.patient_name, date: rescheduleDate, time: formatAppointmentTime(time, locale) }) });
      setRescheduleTarget(null);
      setRescheduleDate('');
      setRescheduleSlots([]);
    } catch (e) {
      setRescheduleError(e instanceof Error ? e.message : t('appointmentsPage.rescheduleFailed'));
    } finally {
      setRescheduleSaving(false);
    }
  }

  // Persist a drag & drop move through the existing reschedule API (same backend
  // rules: conflicts → 409, provider not assigned → 403). No optimistic update:
  // the card only moves when the server confirms, so a failed save never looks
  // successful. Concurrent drops are blocked while a request is in flight.
  async function handleDropMove(targetDate: string) {
    if (draggingId === null || dropSavingId !== null) return;
    const appointment = appointments.find((item) => item.id === draggingId);
    setDraggingId(null);
    if (!appointment || !clinicId) return;
    if (appointment.appointment_date === targetDate) return;
    const time = (appointment.appointment_time || '').slice(0, 5);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      setDropFeedback({ tone: 'error', message: t('appointmentsPage.rescheduleUnavailable') });
      return;
    }
    setDropSavingId(appointment.id);
    setDropFeedback(null);
    try {
      const auth = await authHeaders();
      const response = await fetch(`/api/appointments/reschedule?clinic_id=${encodeURIComponent(clinicId)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...auth },
        body: JSON.stringify({
          appointment_id: String(appointment.id),
          date: targetDate,
          time,
          provider_id: appointment.provider_id ?? null,
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error || t('appointmentsPage.rescheduleFailed'));
      const updated = body?.data ?? {};
      setAppointments((current) => current.map((item) => item.id === appointment.id
        ? { ...item, ...updated, appointment_date: targetDate, appointment_time: updated?.appointment_time ?? time }
        : item));
      setDropFeedback({
        tone: appointment.provider_id ? 'success' : 'warning',
        message: appointment.provider_id
          ? t('appointmentsPage.dropSuccess', { patient: appointment.patient_name, date: targetDate, time: formatAppointmentTime(time, locale) })
          : t('appointmentsPage.dropSuccessWithoutProvider', { patient: appointment.patient_name, date: targetDate, time: formatAppointmentTime(time, locale) }),
      });
    } catch (caughtError) {
      setDropFeedback({
        tone: 'error',
        message: caughtError instanceof Error ? caughtError.message : t('appointmentsPage.rescheduleFailed'),
      });
    } finally {
      setDropSavingId(null);
    }
  }

  // Low-risk, reversible confirmation action; kept direct without a dialog.
  async function confirmAppointment(appointment: Appointment) {
    if (!clinicId) return;
    try {
      const auth = await authHeaders();
      const response = await fetch(`/api/appointments?clinic_id=${encodeURIComponent(clinicId)}&appointment_id=${appointment.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', ...auth },
        body: JSON.stringify({ status: 'confirmed' }),
      });
      if (!response.ok) throw new Error('Unable to update appointment');
      const payload = await response.json();
      const updated = payload?.data ?? payload;
      setAppointments((current) => current.map((a) => a.id === appointment.id ? { ...a, ...updated } : a));
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : t('appointmentsPage.updateFailed'));
    }
  }

  function requestStatusChange(appointment: Appointment, status: string, label: string) {
    setConfirmError(null);
    setConfirmTarget({ appointment, status, label });
  }

  async function performStatusChange() {
    if (!confirmTarget || !clinicId) return;
    setConfirmPending(true);
    setConfirmError(null);
    try {
      const auth = await authHeaders();
      const response = await fetch(`/api/appointments?clinic_id=${encodeURIComponent(clinicId)}&appointment_id=${confirmTarget.appointment.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', ...auth },
        body: JSON.stringify({ status: confirmTarget.status }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || t('appointmentsPage.updateFailed'));
      const updated = payload?.data ?? payload;
      setAppointments((current) => current.map((a) => a.id === confirmTarget.appointment.id ? { ...a, ...updated } : a));
      // B52-B — cancelling from inside the edit panel must close that panel too,
      // otherwise the receptionist keeps staring at an editor for a dead slot.
      if (rescheduleTarget && rescheduleTarget.id === confirmTarget.appointment.id) {
        setRescheduleTarget(null);
        setRescheduleDate('');
        setRescheduleSlots([]);
        setRescheduleError(null);
      }
      setConfirmTarget(null);
    } catch (caughtError) {
      setConfirmError(caughtError instanceof Error ? caughtError.message : t('appointmentsPage.updateFailed'));
    } finally {
      setConfirmPending(false);
    }
  }

  return (
    <div className="space-y-6">
      <DashboardSection title={t('appointmentsPage.weekTitle')} subtitle={t('appointmentsPage.weekSubtitle')}>
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => setView('week')} className={`rounded-full px-4 py-2 text-sm font-semibold transition ${view === 'week' ? 'bg-cyan-500 text-slate-950' : 'border border-slate-700 text-slate-300 hover:border-cyan-500/70'}`}>{t('appointmentsPage.weekView')}</button>
          <button type="button" onClick={() => setView('day')} className={`rounded-full px-4 py-2 text-sm font-semibold transition ${view === 'day' ? 'bg-cyan-500 text-slate-950' : 'border border-slate-700 text-slate-300 hover:border-cyan-500/70'}`}>{t('appointmentsPage.dayView')}</button>
          <button
            type="button"
            onClick={() => setIsFormOpen((current) => !current)}
            disabled={subscriptionExpired}
            title={subscriptionExpired ? t('appointmentsPage.subscriptionRequired') : undefined}
            className="rounded-full bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t('appointmentsPage.createAppointment')}
          </button>
        </div>

        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950/50 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => moveWeek(-1)} aria-label={t('appointmentsPage.previousWeek')} title={t('appointmentsPage.previousWeek')} className="flex items-center gap-1 rounded-full border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-cyan-500/70 hover:text-cyan-300">
              <ChevronRight size={14} />
              <span>{t('appointmentsPage.previousWeek')}</span>
            </button>
            <button type="button" onClick={goToToday} title={t('appointmentsPage.currentWeek')} className="rounded-full border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-cyan-500/70 hover:text-cyan-300">
              {t('appointmentsPage.currentWeek')}
            </button>
            <button type="button" onClick={() => moveWeek(1)} aria-label={t('appointmentsPage.nextWeek')} title={t('appointmentsPage.nextWeek')} className="flex items-center gap-1 rounded-full border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-cyan-500/70 hover:text-cyan-300">
              <span>{t('appointmentsPage.nextWeek')}</span>
              <ChevronLeft size={14} />
            </button>
          </div>
          <p className="text-sm font-semibold text-cyan-300">{calendarLabel}</p>
        </div>

        {view === 'day' && (
          <div className="mb-5 flex items-center gap-2">
            <button type="button" onClick={() => moveDay(-1)} aria-label={t('appointmentsPage.previousDay')} title={t('appointmentsPage.previousDay')} className="rounded-full border border-slate-700 p-2 text-slate-300 hover:border-cyan-500/70 hover:text-cyan-300">
              <ChevronRight size={16} />
            </button>
            <div className="flex flex-1 flex-wrap items-center justify-center gap-2">
              {days.map((day, index) => (
                <button
                  key={day.isoDate}
                  type="button"
                  onClick={() => setSelectedDayIndex(index)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${index === effectiveDayIndex ? 'bg-cyan-500 text-slate-950' : 'border border-slate-700 text-slate-300 hover:border-cyan-500/70'}`}
                >
                  {dayNames[index]}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => moveDay(1)} aria-label={t('appointmentsPage.nextDay')} title={t('appointmentsPage.nextDay')} className="rounded-full border border-slate-700 p-2 text-slate-300 hover:border-cyan-500/70 hover:text-cyan-300">
              <ChevronLeft size={16} />
            </button>
          </div>
        )}

        {rescheduleTarget && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="mb-5 rounded-[1.5rem] border border-cyan-500/40 bg-slate-950/70 p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="flex items-center gap-2 text-sm font-semibold text-white"><Pencil size={14} className="text-cyan-300" />{t('appointmentsPage.editAppointment')}</p>
                <p className="mt-1 text-xs text-slate-400">
                  {rescheduleTarget.patient_name} — {rescheduleTarget.service} — {formatAppointmentTime(rescheduleTarget.appointment_time, locale)}
                </p>
              </div>
              <span className="rounded-full border border-slate-700 px-3 py-1 text-[11px] text-slate-300">
                {t('appointmentsPage.currentProvider', { name: rescheduleTarget.provider_name ?? t('appointmentsPage.unknownProvider') })}
              </span>
            </div>

            {rescheduleError && (
              <motion.div
                role="alert"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-3 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300"
              >
                {rescheduleError}
              </motion.div>
            )}

            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <label className="block">
                <span className="text-xs text-slate-400">{t('appointmentsPage.providerOrService')}</span>
                <select
                  value={rescheduleProviderId}
                  onChange={(event) => { setRescheduleProviderId(event.target.value); setRescheduleSlots([]); setRescheduleError(null); }}
                  disabled={providersLoading}
                  className="mt-1 w-full rounded-2xl border border-slate-800 bg-slate-900 px-4 py-3 text-slate-100 disabled:opacity-60"
                >
                  <option value="">{providersLoading ? t('appointmentsPage.loadingProviders') : t('appointmentsPage.chooseProvider')}</option>
                  {providers.map((provider) => (
                    <option key={provider.id} value={provider.id}>
                      {provider.name}{provider.title ? ` — ${provider.title}` : ''}
                    </option>
                  ))}
                </select>
                {!providersLoading && providers.length === 0 && (
                  <span className="mt-1 block text-[11px] text-amber-300">{t('appointmentsPage.noProviders')}</span>
                )}
              </label>
              <label className="block">
                <span className="text-xs text-slate-400">{t('appointmentsPage.newDate')}</span>
                <input
                  type="date"
                  value={rescheduleDate}
                  onChange={(e) => { setRescheduleDate(e.target.value); setRescheduleSlots([]); }}
                  className="mt-1 w-full rounded-2xl border border-slate-800 bg-slate-900 px-4 py-3 text-slate-100"
                />
              </label>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={loadRescheduleSlots}
                  disabled={!rescheduleDate || !rescheduleProviderId || rescheduleLoading}
                  className="rounded-full bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 hover:shadow-[0_0_20px_-4px_rgba(6,182,212,0.7)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {rescheduleLoading ? (
                    <span className="flex items-center gap-1.5" aria-label={t('appointmentsPage.loadingAvailableTimes')}>
                      {[0, 1, 2].map((bar) => <Skeleton key={bar} className="h-3 w-3 rounded-full" />)}
                    </span>
                  ) : t('appointmentsPage.loadAvailableTimes')}
                </button>
              </div>
            </div>
            <div className="mt-4">
              {rescheduleLoading ? (
                <div className="flex flex-wrap gap-2" aria-busy="true" aria-label={t('appointmentsPage.loadingAvailableTimes')}>
                  {[0, 1, 2, 3, 4].map((chip) => <Skeleton key={chip} className="h-7 w-16 rounded-full" />)}
                </div>
              ) : rescheduleSlots.length === 0 && rescheduleDate ? (
                <p className="text-sm text-slate-500">{t('appointmentsPage.noAvailableTimes')}</p>
              ) : rescheduleSlots.length === 0 ? (
                <p className="text-sm text-slate-500">{t('appointmentsPage.chooseProviderAndDate')}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {rescheduleSlots.map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => confirmReschedule(slot)}
                      disabled={rescheduleSaving}
                      className="rounded-full border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:border-cyan-500/70 hover:text-cyan-300 hover:shadow-[0_0_18px_-6px_rgba(6,182,212,0.8)] active:scale-95 disabled:opacity-60"
                    >
                      {slot.slice(11, 16)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => requestStatusChange(rescheduleTarget, 'cancelled', t('appointmentsPage.cancelAppointment'))}
                className="rounded-full bg-red-500/15 px-4 py-2 text-sm font-semibold text-red-300 transition hover:bg-red-500/25 hover:shadow-[0_0_18px_-6px_rgba(239,68,68,0.8)] active:scale-95"
              >
                {t('appointmentsPage.cancelAppointment')}
              </button>
              <button
                type="button"
                onClick={() => { setRescheduleTarget(null); setRescheduleDate(''); setRescheduleSlots([]); setRescheduleError(null); }}
                className="rounded-full border border-slate-700 px-4 py-2 text-sm text-slate-300 transition hover:border-slate-500 hover:bg-slate-800/60 active:scale-95"
              >
                {t('appointmentsPage.close')}
              </button>
            </div>
          </motion.div>
        )}

        {isFormOpen ? (
          <form onSubmit={handleCreateAppointment} className="mb-5 rounded-[1.5rem] border border-slate-800 bg-slate-950/70 p-5">
            <div className="grid gap-4 md:grid-cols-2">
              <select value={formState.patient_id} onChange={(event) => setFormState((current) => ({ ...current, patient_id: event.target.value }))} className="rounded-3xl border border-slate-800 bg-slate-900 px-4 py-3 text-slate-100" required disabled={patientsLoading}>
                <option value="">{patientsLoading ? t('appointmentsPage.loadingPatients') : t('appointmentsPage.choosePatient')}</option>
                {patients.map((patient) => <option key={patient.id} value={patient.id}>{patient.name}</option>)}
              </select>
              <select value={formState.service} onChange={(event) => setFormState((current) => ({ ...current, service: event.target.value }))} className="rounded-3xl border border-slate-800 bg-slate-900 px-4 py-3 text-slate-100" required disabled={servicesLoading}>
                <option value="">{servicesLoading ? t('appointmentsPage.loadingServices') : t('appointmentsPage.chooseService')}</option>
                {services.map((service) => <option key={service.id} value={service.name}>{service.name}</option>)}
              </select>
              <input type="date" value={formState.appointment_date} onChange={(event) => setFormState((current) => ({ ...current, appointment_date: event.target.value }))} className="rounded-3xl border border-slate-800 bg-slate-900 px-4 py-3 text-slate-100" required />
              <input type="time" value={formState.appointment_time} onChange={(event) => setFormState((current) => ({ ...current, appointment_time: event.target.value }))} className="rounded-3xl border border-slate-800 bg-slate-900 px-4 py-3 text-slate-100" required />
            </div>
            <div className="mt-4 flex gap-3">
              <button type="submit" disabled={subscriptionExpired || submitting || patientsLoading || servicesLoading || services.length === 0} title={subscriptionExpired ? t('appointmentsPage.subscriptionRequired') : undefined} className="rounded-full bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-60">{submitting ? t('appointmentsPage.saving') : t('appointmentsPage.saveAppointment')}</button>
              <button type="button" onClick={() => setIsFormOpen(false)} className="rounded-full border border-slate-700 px-4 py-2 text-sm text-slate-300">{t('appointmentsPage.cancel')}</button>
            </div>
            {patientsError && <p role="alert" className="mt-3 text-sm text-red-300">{patientsError}</p>}
            {error && <div role="alert" className="mt-3 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>}
            {!servicesLoading && services.length === 0 && (
              <p className="mt-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
                {t('appointmentsPage.noClinicServices')}
              </p>
            )}
          </form>
        ) : null}

        {dropFeedback && (
          <div
            role={dropFeedback.tone === 'error' ? 'alert' : 'status'}
            className={`mb-4 rounded-2xl border px-4 py-3 text-sm ${dropFeedback.tone === 'error' ? 'border-red-500/40 bg-red-500/10 text-red-300' : dropFeedback.tone === 'warning' ? 'border-amber-500/40 bg-amber-500/10 text-amber-300' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'}`}
          >
            {dropFeedback.message}
          </div>
        )}
        {patientHistoryError && (
          <div className="mb-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200" role="status">
            {patientHistoryError}
          </div>
        )}
        {!patientHistoryReady && appointments.some((appointment) => appointment.patient_id) && (
          <p className="mb-4 text-xs text-slate-400" role="status">جارٍ تحميل سجل المواعيد لحساب مخاطر عدم الحضور…</p>
        )}

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Skeleton className="h-32" />
            <Skeleton className="h-32" />
            <Skeleton className="h-32" />
            <Skeleton className="h-32" />
          </div>
        ) : displayError ? (
          <div className="space-y-4">
            <div className="rounded-[1.5rem] border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200 shadow-[0_0_20px_-10px_rgba(251,191,36,0.85)]">
              {displayError}
            </div>
            <EmptyState title={t('appointmentsPage.serviceUnavailable')} description={displayError} />
          </div>
        ) : appointments.length === 0 ? (
          <EmptyState title={t('appointmentsPage.noScheduledAppointments')} description={t('appointmentsPage.appointmentsEmpty')} />
        ) : (
          <div className={gridClasses}>
            {headers.map((column) => {
              const dayIndex = column.dayIndex;
              const accent = dayAccents[dayIndex] ?? dayAccents[0];
              const isToday = column.isoDate === todayIsoStr;
              const columnCardClass = view === 'week' ? 'w-[min(640px,92vw)] shrink-0 snap-center xl:w-auto' : 'w-[min(760px,100%)]';
              return (
              <div key={column.isoDate} className={`${columnCardClass} rounded-[1.5rem] border bg-slate-950/70 p-4 transition ${isToday ? 'border-cyan-500/60' : 'border-slate-800 hover:border-slate-700'}`} onDragOver={(event) => event.preventDefault()} onDrop={() => void handleDropMove(column.isoDate)}>
                <div className={`flex items-center justify-between gap-2 rounded-2xl bg-gradient-to-br ${accent.grad} px-3 py-2.5 border ${accent.ring}`}>
                  <div className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${accent.dot}`} />
                    <p className={`text-sm font-bold ${accent.text}`}>{dayNames[dayIndex]}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className={`rounded-full border px-3 py-0.5 text-xs font-semibold ${accent.badge}`}>{column.isoDate.slice(5)}</span>
                    {isToday && <span className="rounded-full bg-cyan-500 px-2 py-0.5 text-[10px] font-bold text-slate-950">{t('appointmentsPage.today')}</span>}
                  </div>
                </div>
                <div className="mt-4 space-y-3">
                  {column.items.length === 0 ? (
                    <div className={`rounded-2xl border border-dashed px-3 py-8 text-center text-sm text-slate-400 ${accent.ring}`}>
                      <p className="text-3xl">🦷</p>
                      <p className="mt-2 text-slate-400">{t('appointmentsPage.noBookings')}</p>
                      <p className="text-xs text-slate-500">{t('appointmentsPage.dayAvailable')}</p>
                    </div>
                  ) : (
                    column.items.map((appointment) => {
                      const noShowRisk = noShowRiskByAppointmentId.get(String(appointment.id));
                      const riskBadgeClass = noShowRisk?.level === 'high'
                        ? 'border-red-500/40 bg-red-500/10 text-red-300'
                        : noShowRisk?.level === 'medium'
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                          : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300';
                      // Horizontal wide card — status accent (confirmed=green,
                      // pending=amber, cancelled=red, completed=cyan, no_show=slate).
                      const accentBorder =
                        appointment.status === 'confirmed' ? 'border-r-4 border-r-emerald-500' :
                        appointment.status === 'pending' || appointment.status === 'scheduled' ? 'border-r-4 border-r-amber-500' :
                        appointment.status === 'cancelled' ? 'border-r-4 border-r-red-500' :
                        appointment.status === 'completed' ? 'border-r-4 border-r-cyan-500' :
                        appointment.status === 'no_show' ? 'border-r-4 border-r-slate-500' : 'border-r-4 border-r-slate-700';
                      return (
                      <article key={appointment.id} draggable={!isTouchDevice && dropSavingId !== appointment.id} onDragStart={() => { if (!isTouchDevice && dropSavingId === null) setDraggingId(appointment.id); }} className={`rounded-2xl border border-slate-800 bg-slate-900/80 p-3 transition ${accentBorder} ${!isTouchDevice ? 'cursor-grab hover:-translate-y-0.5 hover:border-cyan-500/50' : ''} ${dropSavingId === appointment.id ? 'animate-pulse opacity-60' : ''}`}>
                        {/* Line 1: patient + time + service + doctor */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <p className="text-sm font-bold text-white">{appointment.patient_name}</p>
                          <span className="flex items-center gap-1 text-xs text-slate-300"><Clock3 size={12} />{formatAppointmentTime(appointment.appointment_time, locale)}</span>
                          <span className="text-xs text-slate-300">🦷 {appointment.service}</span>
                          {appointment.provider_name && <span className="text-xs text-slate-400">👨‍⚕️ {appointment.provider_name}</span>}
                        </div>
                        {/* Line 2: date + status + actions */}
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs text-slate-400">
                            <CalendarDays size={12} />
                            <span>{column.isoDate}</span>
                            <StatusPill tone={statusToneMap[appointment.status] ?? 'neutral'}>{appointmentStatus(appointment.status)}</StatusPill>
                            {noShowRisk && (
                              <details className="relative">
                                <summary
                                  className={`list-none cursor-pointer rounded-full border px-2 py-1 text-[10px] font-semibold ${riskBadgeClass}`}
                                  title={noShowRisk.reasons.join('، ') || 'لا توجد عوامل مخاطرة مسجلة'}
                                  aria-label={`مخاطر عدم الحضور: ${noShowRisk.level === 'high' ? 'مرتفع' : noShowRisk.level === 'medium' ? 'متوسط' : 'منخفض'}`}
                                >
                                  {noShowRisk.level === 'high' ? '🔴 مرتفع' : noShowRisk.level === 'medium' ? '🟡 متوسط' : '🟢 منخفض'}
                                </summary>
                                <div className="absolute right-0 top-full z-30 mt-1 w-64 rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs leading-5 text-slate-200 shadow-xl">
                                  {noShowRisk.reasons.length > 0 ? noShowRisk.reasons.join('، ') : 'لا توجد عوامل مخاطرة مسجلة'}
                                </div>
                              </details>
                            )}
                            {!isTouchDevice && <span className="hidden items-center gap-1 text-slate-500 sm:flex"><GripVertical size={11} />{t('appointmentsPage.dragToReschedule')}</span>}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {appointment.status !== 'completed' && appointment.status !== 'cancelled' && appointment.status !== 'no_show' && (
                              <button
                                type="button"
                                onClick={() => void openReschedule(appointment)}
                                title={t('appointmentsPage.editProviderDateTime')}
                                className="inline-flex items-center gap-1 rounded-full bg-blue-500/15 px-3 py-1.5 text-xs font-semibold text-blue-200 transition hover:bg-blue-500/25 hover:shadow-[0_0_18px_-6px_rgba(59,130,246,0.9)] active:scale-95"
                              >
                                <Pencil size={11} />{t('appointmentsPage.edit')}
                              </button>
                            )}
                            {appointment.status !== 'confirmed' && appointment.status !== 'completed' && appointment.status !== 'no_show' && (
                              <button type="button" onClick={() => confirmAppointment(appointment)} className="rounded-full bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25 active:scale-95">{t('appointmentsPage.confirm')}</button>
                            )}
                            {appointment.status !== 'completed' && appointment.status !== 'cancelled' && appointment.status !== 'no_show' && (
                              <button type="button" onClick={() => requestStatusChange(appointment, 'completed', t('appointmentsPage.markCompleted'))} className="rounded-full bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-300 transition hover:bg-cyan-500/25 active:scale-95">{t('appointmentsPage.completed')}</button>
                            )}
                            {appointment.status !== 'cancelled' && appointment.status !== 'completed' && appointment.status !== 'no_show' && (
                              <button type="button" onClick={() => requestStatusChange(appointment, 'cancelled', t('appointmentsPage.cancelAppointment'))} className="rounded-full bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-300 transition hover:bg-red-500/25 hover:shadow-[0_0_18px_-6px_rgba(239,68,68,0.9)] active:scale-95">{t('appointmentsPage.cancel')}</button>
                            )}
                            {appointment.status !== 'cancelled' && appointment.status !== 'completed' && appointment.status !== 'no_show' && (
                              <button type="button" onClick={() => requestStatusChange(appointment, 'no_show', t('appointmentsPage.markNoShow'))} className="rounded-full bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25 active:scale-95">{t('appointmentsPage.noShow')}</button>
                            )}
                            {(appointment.status === 'cancelled' || appointment.status === 'completed' || appointment.status === 'no_show') && (
                              <span className="rounded-full border border-slate-800 bg-slate-900/60 px-3 py-1.5 text-xs text-slate-500">{t('appointmentsPage.closedNoActions')}</span>
                            )}
                          </div>
                        </div>
                      </article>
                      );
                    })
                  )}
                </div>
              </div>
            );
            })}
          </div>
        )}

        <ConfirmDialog
          open={confirmTarget !== null}
          title={confirmTarget ? `${confirmTarget.label}` : ''}
          description={confirmTarget ? t('appointmentsPage.confirmDialogDescription', { action: confirmTarget.label, patient: confirmTarget.appointment.patient_name, service: confirmTarget.appointment.service }) : ''}
          confirmLabel={t('appointmentsPage.confirm')}
          cancelLabel={t('appointmentsPage.back')}
          tone={confirmTarget?.status === 'cancelled' || confirmTarget?.status === 'no_show' ? 'danger' : 'primary'}
          pending={confirmPending}
          error={confirmError}
          onConfirm={() => void performStatusChange()}
          onClose={() => {
            if (!confirmPending) setConfirmTarget(null);
          }}
        />
      </DashboardSection>

      <DashboardSection title={t('appointmentsPage.waitlist')} subtitle={t('appointmentsPage.waitlistSubtitle')}>
        <WaitlistManager />
      </DashboardSection>
    </div>
  );
}
