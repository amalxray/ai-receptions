'use client';

import { useEffect, useState, type FormEvent } from 'react';

type Identity = { clinic_id: string; patient_id: string; email: string };
type Appt = {
  id: string;
  service: string;
  appointment_date: string;
  scheduled_at: string | null;
  status: string;
};
type ClinicNow = { date: string; time: string };
type AppointmentsResponse = { appointments: Appt[]; clinicNow: ClinicNow };

async function fetchAppointments(): Promise<AppointmentsResponse> {
  const res = await fetch('/api/portal/appointments', { credentials: 'include' });
  const body = (await res.json()) as AppointmentsResponse & { error?: string };
  if (!res.ok) throw new Error(body.error ?? 'PORTAL_QUERY_FAILED');
  return body;
}

function appointmentKey(appointment: Appt): string {
  const time = appointment.scheduled_at?.slice(11, 16) ?? '00:00';
  return `${appointment.appointment_date}T${time}`;
}

function errorMessage(code: string): string {
  const messages: Record<string, string> = {
    APPOINTMENT_NOT_FOUND: 'لم يتم العثور على الموعد أو لا تملك صلاحية الوصول إليه.',
    APPOINTMENT_CANNOT_CANCEL: 'لا يمكن إلغاء هذا الموعد بسبب حالته الحالية.',
    APPOINTMENT_NOT_FUTURE: 'لا يمكن تعديل موعد بدأ أو انتهى بالفعل.',
    APPOINTMENT_MUST_BE_FUTURE: 'اختر تاريخاً ووقتاً في المستقبل.',
    APPOINTMENT_CHANGED: 'تغير الموعد أثناء تنفيذ الطلب. حدّث الصفحة وحاول مجدداً.',
    SLOT_UNAVAILABLE: 'هذا الوقت غير متاح. اختر وقتاً آخر.',
    PROVIDER_NOT_FOUND: 'لم يتم العثور على الطبيب المحدد.',
    PROVIDER_NOT_ASSIGNED: 'الطبيب المحدد لا يقدم هذه الخدمة.',
    SERVICE_NOT_FOUND: 'لم يتم العثور على الخدمة.',
    PORTAL_QUERY_FAILED: 'تعذر تحميل المواعيد. حاول تحديث الصفحة.',
    APPOINTMENT_CANCEL_FAILED: 'تعذر إلغاء الموعد. حاول مجدداً.',
    APPOINTMENT_RESCHEDULE_FAILED: 'تعذرت إعادة جدولة الموعد. حاول مجدداً.',
  };
  return messages[code] ?? code;
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    tentative: 'بانتظار التأكيد',
    pending_confirmation: 'بانتظار التأكيد',
    confirmed: 'مؤكد',
    scheduled: 'مجدول',
    cancelled: 'ملغي',
    completed: 'مكتمل',
    no_show: 'لم يحضر',
  };
  return labels[status] ?? status;
}

export default function PortalPage() {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [appointments, setAppointments] = useState<Appt[]>([]);
  const [clinicNow, setClinicNow] = useState<ClinicNow | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'unlinked' | 'error'>('loading');
  const [pageError, setPageError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [reschedulingId, setReschedulingId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/portal/identity', { credentials: 'include' });
        if (res.status === 401) {
          if (!cancelled) window.location.replace('/portal/login?error=session_expired');
          return;
        }
        if (!res.ok) {
          if (!cancelled) {
            setPageError('تعذر التحقق من حسابك. حاول تسجيل الدخول مجدداً أو تواصل مع العيادة.');
            setState('error');
          }
          return;
        }
        const { identity: ident } = (await res.json()) as { identity?: Identity; linked?: boolean };
        if (!ident) {
          if (!cancelled) setState('unlinked');
          return;
        }
        if (cancelled) return;
        setIdentity(ident);
        const data = await fetchAppointments();
        if (cancelled) return;
        setAppointments(data.appointments ?? []);
        setClinicNow(data.clinicNow ?? null);
        setState('ready');
      } catch {
        if (cancelled) return;
        setPageError('تعذر تحميل المواعيد. حاول تحديث الصفحة.');
        setState('ready');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function reloadAppointments() {
    const data = await fetchAppointments();
    setAppointments(data.appointments ?? []);
    setClinicNow(data.clinicNow ?? null);
  }

  async function cancelAppointment(appointment: Appt) {
    if (!window.confirm('هل تريد إلغاء هذا الموعد؟')) return;
    setSavingId(appointment.id);
    setActionMessage('');
    try {
      const res = await fetch(`/api/portal/appointments/${appointment.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'APPOINTMENT_CANCEL_FAILED');
      await reloadAppointments();
      setActionMessage('تم إلغاء الموعد.');
    } catch (error) {
      setActionMessage(errorMessage(error instanceof Error ? error.message : 'APPOINTMENT_CANCEL_FAILED'));
    } finally {
      setSavingId(null);
    }
  }

  async function rescheduleAppointment(event: FormEvent<HTMLFormElement>, appointmentId: string) {
    event.preventDefault();
    setSavingId(appointmentId);
    setActionMessage('');
    try {
      const res = await fetch(`/api/portal/appointments/${appointmentId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: rescheduleDate, time: rescheduleTime }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'APPOINTMENT_RESCHEDULE_FAILED');
      await reloadAppointments();
      setReschedulingId(null);
      setActionMessage('تمت إعادة جدولة الموعد.');
    } catch (error) {
      setActionMessage(errorMessage(error instanceof Error ? error.message : 'APPOINTMENT_RESCHEDULE_FAILED'));
    } finally {
      setSavingId(null);
    }
  }

  if (state === 'loading') return <main dir="rtl" style={{ padding: 40 }}>جارٍ التحميل…</main>;
  if (state === 'unlinked') {
    return (
      <main dir="rtl" style={{ maxWidth: 480, margin: '80px auto', padding: 24 }}>
        <h1 style={{ fontSize: 20 }}>بوابة المراجع</h1>
        <p>تم تسجيل الدخول، لكن لا يوجد ملف مراجع مرتبط بهذا الحساب.</p>
        <p>تواصل مع العيادة لربط بريدك الإلكتروني بملفك.</p>
      </main>
    );
  }
  if (state === 'error') {
    return (
      <main dir="rtl" style={{ maxWidth: 480, margin: '80px auto', padding: 24 }}>
        <p role="alert">{pageError}</p>
        <a href="/portal/login">العودة لتسجيل الدخول</a>
      </main>
    );
  }

  const nowKey = clinicNow ? `${clinicNow.date}T${clinicNow.time}` : null;
  const isUpcoming = (appointment: Appt) => nowKey !== null && appointmentKey(appointment) > nowKey;
  const upcoming = appointments.filter(isUpcoming).sort((a, b) => appointmentKey(a).localeCompare(appointmentKey(b)));
  const previous = appointments.filter((appointment) => !isUpcoming(appointment))
    .sort((a, b) => appointmentKey(b).localeCompare(appointmentKey(a)));
  const terminalStatuses = new Set(['cancelled', 'completed', 'no_show']);
  const clinicIdForBooking = identity?.clinic_id.trim();
  const bookingHref = clinicIdForBooking
    ? `/book?clinic_id=${encodeURIComponent(clinicIdForBooking)}`
    : null;

  return (
    <main dir="rtl" style={{ maxWidth: 720, margin: '40px auto', padding: 24 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <h1 style={{ fontSize: 20 }}>بوابة المراجع</h1>
        <button
          onClick={async () => {
            await fetch('/api/portal/auth/signout', { method: 'POST' });
            window.location.href = '/portal/login';
          }}
          style={{ padding: 8, borderRadius: 8, cursor: 'pointer' }}
        >
          تسجيل الخروج
        </button>
      </header>
      <p style={{ color: '#555', fontSize: 14 }}>
        مواعيدي — <span dir="ltr">{identity?.email}</span>
      </p>
      {bookingHref && (
        <a
          href={bookingHref}
          style={{ display: 'inline-block', margin: '8px 0 16px', padding: '9px 14px', borderRadius: 8, background: '#155eef', color: '#fff', textDecoration: 'none' }}
        >
          حجز موعد جديد
        </a>
      )}
      {identity && !bookingHref && (
        <p role="alert" style={{ color: '#b42318', fontSize: 14 }}>
          تعذر تحديد العيادة للحجز. تواصل مع العيادة.
        </p>
      )}
      {(pageError || actionMessage) && (
        <p role="status" style={{ color: pageError ? '#b42318' : '#344054', fontSize: 14 }}>
          {pageError || actionMessage}
        </p>
      )}
      {!clinicNow && !pageError && (
        <p role="status" style={{ color: '#b42318', fontSize: 14 }}>
          تعذر تحديد التوقيت المحلي للعيادة، لذلك لا يمكن عرض المواعيد حسب ترتيبها الزمني.
        </p>
      )}

      <AppointmentSection
        title="المواعيد القادمة"
        appointments={upcoming}
        emptyMessage="لا توجد مواعيد قادمة."
        clinicDate={clinicNow?.date ?? ''}
        savingId={savingId}
        reschedulingId={reschedulingId}
        rescheduleDate={rescheduleDate}
        rescheduleTime={rescheduleTime}
        onCancel={cancelAppointment}
        onStartReschedule={(appointment) => {
          setReschedulingId(appointment.id);
          setRescheduleDate(appointment.appointment_date);
          setRescheduleTime(appointment.scheduled_at?.slice(11, 16) ?? '');
        }}
        onStopReschedule={() => setReschedulingId(null)}
        onDateChange={setRescheduleDate}
        onTimeChange={setRescheduleTime}
        onReschedule={rescheduleAppointment}
        canCancel={(appointment) => appointment.status === 'tentative' || appointment.status === 'confirmed'}
        canReschedule={(appointment) => !terminalStatuses.has(appointment.status)}
      />
      <AppointmentSection
        title="المواعيد السابقة"
        appointments={previous}
        emptyMessage="لا توجد مواعيد سابقة."
      />
    </main>
  );
}

function AppointmentSection(props: {
  title: string;
  appointments: Appt[];
  emptyMessage: string;
  clinicDate?: string;
  savingId?: string | null;
  reschedulingId?: string | null;
  rescheduleDate?: string;
  rescheduleTime?: string;
  onCancel?: (appointment: Appt) => void;
  onStartReschedule?: (appointment: Appt) => void;
  onStopReschedule?: () => void;
  onDateChange?: (date: string) => void;
  onTimeChange?: (time: string) => void;
  onReschedule?: (event: FormEvent<HTMLFormElement>, appointmentId: string) => void;
  canCancel?: (appointment: Appt) => boolean;
  canReschedule?: (appointment: Appt) => boolean;
}) {
  return (
    <section style={{ marginTop: 16 }}>
      <h2 style={{ fontSize: 18, marginBottom: 10 }}>{props.title}</h2>
      {props.appointments.length === 0 ? (
        <p style={{ color: '#666' }}>{props.emptyMessage}</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 8 }}>
          {props.appointments.map((appointment) => {
            const isSaving = props.savingId === appointment.id;
            return (
              <li
                key={appointment.id}
                style={{ border: '1px solid #e2e2e2', borderRadius: 8, padding: 12, background: '#fafafa' }}
              >
                <strong>{appointment.service}</strong>
                <div style={{ fontSize: 14, color: '#555' }}>
                  {appointment.appointment_date}
                  {appointment.scheduled_at ? ` — ${appointment.scheduled_at.slice(11, 16)}` : ''}
                  {' — الحالة: '}{statusLabel(appointment.status)}
                </div>
                {props.canCancel?.(appointment) && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => props.onCancel?.(appointment)}
                    style={{ margin: '10px 8px 0 0', padding: '7px 10px', borderRadius: 6, cursor: 'pointer' }}
                  >
                    إلغاء
                  </button>
                )}
                {props.canReschedule?.(appointment) && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => props.onStartReschedule?.(appointment)}
                    style={{ margin: '10px 8px 0 0', padding: '7px 10px', borderRadius: 6, cursor: 'pointer' }}
                  >
                    إعادة جدولة
                  </button>
                )}
                {props.reschedulingId === appointment.id && (
                  <form
                    onSubmit={(event) => props.onReschedule?.(event, appointment.id)}
                    style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12, alignItems: 'end' }}
                  >
                    <label style={{ display: 'grid', gap: 4, fontSize: 13 }}>
                      التاريخ
                      <input
                        type="date"
                        required
                        min={props.clinicDate}
                        value={props.rescheduleDate}
                        onChange={(event) => props.onDateChange?.(event.target.value)}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 4, fontSize: 13 }}>
                      الوقت
                      <input
                        type="time"
                        required
                        value={props.rescheduleTime}
                        onChange={(event) => props.onTimeChange?.(event.target.value)}
                      />
                    </label>
                    <button type="submit" disabled={isSaving} style={{ padding: '7px 10px', borderRadius: 6 }}>
                      {isSaving ? 'جارٍ الحفظ…' : 'حفظ'}
                    </button>
                    <button type="button" disabled={isSaving} onClick={props.onStopReschedule} style={{ padding: '7px 10px', borderRadius: 6 }}>
                      إلغاء التعديل
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
