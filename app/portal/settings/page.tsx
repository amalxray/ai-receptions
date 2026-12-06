'use client';

import { useEffect, useState, type FormEvent } from 'react';

const channels = [
  { value: 'email', label: 'البريد الإلكتروني' },
  { value: 'sms', label: 'الرسائل النصية' },
  { value: 'whatsapp', label: 'واتساب' },
  { value: 'telegram', label: 'تيليجرام' },
] as const;

type Channel = (typeof channels)[number]['value'];
type Preferences = {
  opt_out: boolean;
  channels: Channel[];
  dnd_start: string | null;
  dnd_end: string | null;
};

const defaultPreferences: Preferences = {
  opt_out: false,
  channels: ['email'],
  dnd_start: null,
  dnd_end: null,
};

type PortalIdentity = { clinic_id: string };
type PortalAppointment = {
  id: string;
  appointment_date: string;
  scheduled_at: string | null;
  status: string;
};
type PushSubscriptionPayload = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

function isChannel(value: string): value is Channel {
  return channels.some((channel) => channel.value === value);
}

function decodeBase64Url(value: string): ArrayBuffer {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const binary = window.atob(value.replace(/-/g, '+').replace(/_/g, '/') + padding);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return buffer;
}

async function responseError(response: Response, fallback: string): Promise<Error> {
  const body = await response.json().catch(() => null) as { code?: string } | null;
  const messages: Record<string, string> = {
    ENDPOINT_OWNED_BY_OTHER_PATIENT: 'هذا الجهاز مرتبط بحساب مريض آخر. أوقف اشتراكه أولاً ثم أعد المحاولة.',
    PATIENT_NOT_LINKED: 'لا يوجد مريض مرتبط بالموعد القادم.',
    APPOINTMENT_NOT_FOUND: 'تعذر العثور على الموعد القادم.',
    INVALID_PUSH_SUBSCRIPTION: 'بيانات اشتراك Push غير صالحة.',
    SUBSCRIPTION_DB_ERROR: 'تعذر حفظ اشتراك Push. حاول لاحقاً.',
  };
  return new Error((body?.code && messages[body.code]) || fallback);
}

export default function PortalSettingsPage() {
  const [preferences, setPreferences] = useState<Preferences>(defaultPreferences);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pushSupported, setPushSupported] = useState(false);
  const [pushLoading, setPushLoading] = useState(true);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushPermission, setPushPermission] = useState<'default' | 'granted' | 'denied' | 'unsupported'>('default');
  const [pushError, setPushError] = useState<string | null>(null);
  const [pushMessage, setPushMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadPreferences() {
      try {
        const response = await fetch('/api/portal/notification-preferences', { credentials: 'include' });
        if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? 'سجّل الدخول إلى البوابة لعرض تفضيلاتك.' : 'تعذر تحميل التفضيلات.');
        const body = await response.json() as { data: (Partial<Preferences> & { channels?: string[] }) | null };
        if (cancelled) return;
        const stored = body.data;
        setPreferences({
          opt_out: stored?.opt_out ?? false,
          channels: stored?.channels?.filter(isChannel).length
            ? stored.channels.filter(isChannel)
            : defaultPreferences.channels,
          dnd_start: stored?.dnd_start ?? null,
          dnd_end: stored?.dnd_end ?? null,
        });
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'تعذر تحميل التفضيلات.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadPreferences();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadPushState() {
      if (
        !window.isSecureContext ||
        !('Notification' in window) ||
        !('serviceWorker' in navigator) ||
        !('PushManager' in window)
      ) {
        setPushPermission('unsupported');
        setPushLoading(false);
        return;
      }

      setPushSupported(true);
      setPushPermission(Notification.permission);
      try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (!cancelled) setPushEnabled(Boolean(subscription));
      } catch {
        if (!cancelled) setPushError('تعذر التحقق من إعداد Push على هذا الجهاز.');
      } finally {
        if (!cancelled) setPushLoading(false);
      }
    }

    void loadPushState();
    return () => {
      cancelled = true;
    };
  }, []);

  function toggleChannel(channel: Channel) {
    setPreferences((current) => {
      const selected = current.channels.includes(channel);
      if (selected && current.channels.length === 1) return current;
      return {
        ...current,
        channels: selected
          ? current.channels.filter((value) => value !== channel)
          : [...current.channels, channel],
      };
    });
    setSaved(false);
    setError(null);
  }

  async function savePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hasStart = Boolean(preferences.dnd_start);
    const hasEnd = Boolean(preferences.dnd_end);
    if (hasStart !== hasEnd) {
      setError('أدخل وقت بداية فترة عدم الإزعاج ووقت نهايتها معاً.');
      return;
    }
    if (hasStart && preferences.dnd_start === preferences.dnd_end) {
      setError('يجب أن يختلف وقت بداية فترة عدم الإزعاج عن وقت نهايتها.');
      return;
    }

    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const response = await fetch('/api/portal/notification-preferences', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(preferences),
      });
      if (!response.ok) throw new Error('تعذر حفظ التفضيلات. حاول مجددًا.');
      const body = await response.json() as { data?: Partial<Preferences> & { channels?: string[] } };
      if (body.data) {
        setPreferences({
          opt_out: body.data.opt_out ?? preferences.opt_out,
          channels: body.data.channels?.filter(isChannel).length
            ? body.data.channels.filter(isChannel)
            : preferences.channels,
          dnd_start: body.data.dnd_start ?? null,
          dnd_end: body.data.dnd_end ?? null,
        });
      }
      setSaved(true);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'تعذر حفظ التفضيلات.');
    } finally {
      setSaving(false);
    }
  }

  async function getUpcomingAppointment(): Promise<{ identity: PortalIdentity; appointment: PortalAppointment }> {
    const identityResponse = await fetch('/api/portal/identity', { credentials: 'include' });
    if (!identityResponse.ok) throw new Error('سجّل الدخول إلى البوابة لتفعيل Push.');
    const identityBody = await identityResponse.json() as { identity?: PortalIdentity };
    if (!identityBody.identity?.clinic_id) throw new Error('لا يوجد حساب مريض مرتبط بهذه الجلسة.');

    const appointmentsResponse = await fetch('/api/portal/appointments', { credentials: 'include' });
    if (!appointmentsResponse.ok) throw new Error('تعذر تحميل مواعيدك لتفعيل Push.');
    const appointmentsBody = await appointmentsResponse.json() as {
      appointments?: PortalAppointment[];
      clinicNow?: { date: string; time: string };
    };
    if (!appointmentsBody.clinicNow) throw new Error('تعذر تحديد توقيت العيادة.');

    const now = `${appointmentsBody.clinicNow.date}T${appointmentsBody.clinicNow.time}`;
    const appointment = (appointmentsBody.appointments ?? [])
      .filter((item) => !['cancelled', 'completed', 'no_show'].includes(item.status) && item.scheduled_at)
      .filter((item) => `${item.appointment_date}T${item.scheduled_at!.slice(11, 16)}` > now)
      .sort((a, b) => a.appointment_date.localeCompare(b.appointment_date) ||
        (a.scheduled_at ?? '').localeCompare(b.scheduled_at ?? ''))[0];
    if (!appointment) throw new Error('لا يوجد موعد قادم لربط اشتراك Push به.');
    return { identity: identityBody.identity, appointment };
  }

  async function enablePush() {
    if (!pushSupported) return;
    setPushBusy(true);
    setPushError(null);
    setPushMessage(null);
    let createdSubscription: PushSubscription | null = null;
    try {
      const permission = await Notification.requestPermission();
      setPushPermission(permission);
      if (permission !== 'granted') throw new Error('لم تسمح بإشعارات المتصفح.');

      const { identity, appointment } = await getUpcomingAppointment();
      const keyResponse = await fetch('/api/public/push/vapid-public-key');
      if (!keyResponse.ok) throw new Error('إشعارات Push غير مهيأة حالياً.');
      const keyBody = await keyResponse.json() as { data?: { public_key?: string } };
      if (!keyBody.data?.public_key) throw new Error('مفتاح إشعارات Push غير متاح حالياً.');

      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeBase64Url(keyBody.data.public_key),
        });
        createdSubscription = subscription;
      }

      const response = await fetch('/api/public/push/subscribe', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clinic_id: identity.clinic_id,
          appointment_id: appointment.id,
          subscription: subscription.toJSON() as PushSubscriptionPayload,
          user_agent: navigator.userAgent,
        }),
      });
      if (!response.ok) throw await responseError(response, 'تعذر حفظ اشتراك Push.');
      setPushEnabled(true);
      setPushMessage('تم تفعيل Push لهذا الجهاز.');
    } catch (pushEnableError) {
      const message = pushEnableError instanceof Error ? pushEnableError.message : 'تعذر تفعيل Push.';
      if (createdSubscription) {
        try {
          const removed = await createdSubscription.unsubscribe();
          setPushError(removed
            ? message
            : `${message} وتعذر تنظيف اشتراك Push المحلي تلقائياً.`);
        } catch {
          setPushError(`${message} وتعذر تنظيف اشتراك Push المحلي تلقائياً.`);
        }
      } else {
        setPushError(message);
      }
    } finally {
      setPushBusy(false);
    }
  }

  async function disablePush() {
    setPushBusy(true);
    setPushError(null);
    setPushMessage(null);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        setPushEnabled(false);
        setPushMessage('Push غير مفعّل على هذا الجهاز.');
        return;
      }

      const response = await fetch('/api/public/push/unsubscribe', {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      });
      if (!response.ok) throw new Error('تعذر إيقاف Push على الخادم.');
      await subscription.unsubscribe();
      setPushEnabled(false);
      setPushMessage('تم إيقاف Push لهذا الجهاز.');
    } catch (pushDisableError) {
      setPushError(pushDisableError instanceof Error ? pushDisableError.message : 'تعذر إيقاف Push.');
    } finally {
      setPushBusy(false);
    }
  }

  function togglePush(enabled: boolean) {
    if (enabled) void enablePush();
    else void disablePush();
  }

  return (
    <main dir="rtl" style={{ maxWidth: 640, margin: '40px auto', padding: 24 }}>
      <h1 style={{ fontSize: 20 }}>تفضيلات الإشعارات</h1>
      {loading ? (
        <p role="status" style={{ marginTop: 16 }}>جارٍ تحميل التفضيلات…</p>
      ) : (
        <form onSubmit={savePreferences} style={{ display: 'grid', gap: 16, marginTop: 16 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              checked={preferences.opt_out}
              onChange={(event) => {
                setPreferences((current) => ({ ...current, opt_out: event.target.checked }));
                setSaved(false);
                setError(null);
              }}
            />
            إيقاف رسائل التذكير والمتابعة
          </label>

          <fieldset style={{ display: 'grid', gap: 8 }}>
            <legend style={{ marginBottom: 8 }}>قنوات الرسائل المفضلة</legend>
            {channels.map((channel) => (
              <label key={channel.value} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="checkbox"
                  checked={preferences.channels.includes(channel.value)}
                  onChange={() => toggleChannel(channel.value)}
                />
                {channel.label}
              </label>
            ))}
            <p style={{ color: '#666', fontSize: 13, margin: 0 }}>
              اختر قناة واحدة على الأقل، أو فعّل إيقاف رسائل التذكير والمتابعة.
            </p>
          </fieldset>

          <fieldset style={{ display: 'grid', gap: 8 }}>
            <legend style={{ marginBottom: 8 }}>وقت عدم الإزعاج (اختياري)</legend>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              يبدأ
              <input
                type="time"
                value={preferences.dnd_start ?? ''}
                onChange={(event) => {
                  setPreferences((current) => ({ ...current, dnd_start: event.target.value || null }));
                  setSaved(false);
                  setError(null);
                }}
              />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              ينتهي
              <input
                type="time"
                value={preferences.dnd_end ?? ''}
                onChange={(event) => {
                  setPreferences((current) => ({ ...current, dnd_end: event.target.value || null }));
                  setSaved(false);
                  setError(null);
                }}
              />
            </label>
          </fieldset>

          <p style={{ color: '#666', fontSize: 13 }}>
            تطبق القنوات وفترة عدم الإزعاج على رسائل المتابعة التي ترسلها العيادة. إعداد Push مستقل ويُحفظ لهذا الجهاز.
          </p>
          {error && <p role="alert" style={{ color: '#b42318' }}>{error}</p>}
          {saved && <p role="status" style={{ color: '#067647' }}>تم حفظ التفضيلات.</p>}
          <button type="submit" disabled={saving} style={{ padding: 10, borderRadius: 8, cursor: 'pointer' }}>
            {saving ? 'جارٍ الحفظ…' : 'حفظ التفضيلات'}
          </button>
        </form>
      )}

      <section aria-labelledby="push-preferences-title" style={{ display: 'grid', gap: 10, marginTop: 28, padding: 16, border: '1px solid #e2e2e2', borderRadius: 10 }}>
        <h2 id="push-preferences-title" style={{ fontSize: 17, margin: 0 }}>إشعارات Push</h2>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="checkbox"
            checked={pushEnabled}
            disabled={pushLoading || pushBusy || !pushSupported}
            onChange={(event) => togglePush(event.target.checked)}
          />
          تفعيل الإشعارات على هذا الجهاز
        </label>
        {pushLoading && <p role="status" style={{ color: '#666', fontSize: 13, margin: 0 }}>جارٍ التحقق من دعم Push…</p>}
        {!pushLoading && !pushSupported && (
          <p style={{ color: '#666', fontSize: 13, margin: 0 }}>
            Push غير مدعوم في هذا المتصفح أو يتطلب اتصالاً آمناً (HTTPS).
          </p>
        )}
        {pushPermission === 'denied' && (
          <p style={{ color: '#9a6700', fontSize: 13, margin: 0 }}>
            الإشعارات محظورة من إعدادات المتصفح. اسمح بها من إعدادات الموقع أولاً.
          </p>
        )}
        {pushBusy && <p role="status" style={{ color: '#666', fontSize: 13, margin: 0 }}>جارٍ تحديث إعداد Push…</p>}
        {pushError && <p role="alert" style={{ color: '#b42318', fontSize: 13, margin: 0 }}>{pushError}</p>}
        {pushMessage && <p role="status" style={{ color: '#067647', fontSize: 13, margin: 0 }}>{pushMessage}</p>}
        <p style={{ color: '#666', fontSize: 13, margin: 0 }}>
          يتطلب التفعيل إذناً من المتصفح ووجود موعد قادم لربط الاشتراك بحسابك.
        </p>
      </section>
    </main>
  );
}
