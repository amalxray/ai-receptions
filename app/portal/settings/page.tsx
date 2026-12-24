'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  Clock3,
  Info,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquareText,
  Send,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';

const channels = [
  { value: 'email', label: 'البريد الإلكتروني', description: 'رسائل إلى بريدك المسجل', Icon: Mail },
  { value: 'sms', label: 'الرسائل النصية', description: 'تنبيهات عبر SMS', Icon: MessageSquareText },
  { value: 'whatsapp', label: 'واتساب', description: 'رسائل واتساب من العيادة', Icon: MessageCircle },
  { value: 'telegram', label: 'تيليجرام', description: 'رسائل إلى حساب تيليجرام', Icon: Send },
] as const;

type Channel = (typeof channels)[number]['value'];
type ToggleSwitchProps = {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
};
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
    ENDPOINT_OWNED_BY_OTHER_PATIENT: 'هذا الجهاز مرتبط بحساب مراجع آخر. أوقف اشتراكه أولاً ثم أعد المحاولة.',
    PATIENT_NOT_LINKED: 'لا يوجد حساب مراجع مرتبط بالموعد القادم.',
    APPOINTMENT_NOT_FOUND: 'تعذر العثور على الموعد القادم.',
    INVALID_PUSH_SUBSCRIPTION: 'بيانات اشتراك Push غير صالحة.',
    SUBSCRIPTION_DB_ERROR: 'تعذر حفظ اشتراك Push. حاول لاحقاً.',
  };
  return new Error((body?.code && messages[body.code]) || fallback);
}

function ToggleSwitch({ checked, label, disabled = false, onChange }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? 'bg-cyan-400' : 'bg-slate-700'
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute top-1 size-5 rounded-full bg-white shadow transition-all ${
          checked ? 'right-1' : 'right-6'
        }`}
      />
    </button>
  );
}

export default function PortalSettingsPage() {
  const [preferences, setPreferences] = useState<Preferences>(defaultPreferences);
  const [loading, setLoading] = useState(true);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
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
        setPreferencesLoaded(true);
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
    if (!identityBody.identity?.clinic_id) throw new Error('لا يوجد حساب مراجع مرتبط بهذه الجلسة.');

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
    <main dir="rtl" className="relative min-h-[calc(100vh-3.5rem)] px-4 py-8 sm:px-6 sm:py-12">
      <div aria-hidden="true" className="pointer-events-none absolute right-0 top-0 -z-10 h-72 w-72 rounded-full bg-cyan-400/[0.06] blur-3xl" />
      <div className="mx-auto max-w-3xl">
        <header className="mb-8 flex items-start gap-4 sm:mb-10">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-cyan-300/20 bg-cyan-300/10 text-cyan-200 sm:size-14">
            <BellRing aria-hidden="true" size={26} />
          </div>
          <div>
            <p className="text-sm font-semibold text-cyan-200">بوابة المراجع</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">تفضيلات الإشعارات</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300 sm:text-base">
              اختر كيف ومتى تصلك تذكيرات العيادة. يمكنك تغيير هذه الخيارات في أي وقت.
            </p>
          </div>
        </header>

        {loading ? (
          <section role="status" className="flex min-h-40 items-center justify-center gap-3 rounded-3xl border border-white/10 bg-slate-900/70 text-sm text-slate-300">
            <Loader2 aria-hidden="true" className="animate-spin text-cyan-200" size={20} />
            جارٍ تحميل تفضيلاتك…
          </section>
        ) : !preferencesLoaded ? (
          <section role="alert" className="rounded-3xl border border-rose-300/20 bg-rose-400/[0.06] p-5 sm:p-7">
            <div className="flex items-start gap-3">
              <AlertCircle aria-hidden="true" className="mt-0.5 shrink-0 text-rose-200" size={21} />
              <div>
                <h2 className="font-semibold text-white">تعذر تحميل التفضيلات</h2>
                <p className="mt-1 text-sm leading-6 text-slate-300">
                  {error ?? 'يرجى تسجيل الدخول إلى بوابة المراجع ثم المحاولة مجدداً.'}
                </p>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="mt-4 inline-flex min-h-10 items-center justify-center rounded-xl border border-white/10 px-4 text-sm font-semibold text-slate-100 transition hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                >
                  إعادة المحاولة
                </button>
              </div>
            </div>
          </section>
        ) : (
          <form onSubmit={savePreferences} className="space-y-5">
            <section aria-labelledby="reminders-title" className="rounded-3xl border border-white/10 bg-slate-900/75 p-5 shadow-xl shadow-slate-950/20 sm:p-7">
              <div className="flex items-start justify-between gap-5">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-400/10 text-emerald-200">
                    <Bell aria-hidden="true" size={20} />
                  </div>
                  <div>
                    <h2 id="reminders-title" className="font-bold text-white">تذكيرات العيادة والمتابعة</h2>
                    <p className="mt-1 text-sm leading-6 text-slate-300">
                      أوقف رسائل المتابعة التي ترسلها العيادة، أو اتركها مفعّلة.
                    </p>
                  </div>
                </div>
                <ToggleSwitch
                  checked={!preferences.opt_out}
                  label="استقبال تذكيرات العيادة والمتابعة"
                  onChange={(checked) => {
                    setPreferences((current) => ({ ...current, opt_out: !checked }));
                    setSaved(false);
                    setError(null);
                  }}
                />
              </div>
              <div className="mt-5 flex items-start gap-2 rounded-2xl bg-white/[0.035] p-3 text-xs leading-5 text-slate-400">
                <Info aria-hidden="true" className="mt-0.5 shrink-0 text-cyan-200" size={16} />
                <p>هذا الخيار يخص رسائل المتابعة. إدارة إشعارات Push لهذا الجهاز موجودة في البطاقة أدناه.</p>
              </div>
            </section>

            <section aria-labelledby="channels-title" className="rounded-3xl border border-white/10 bg-slate-900/75 p-5 shadow-xl shadow-slate-950/20 sm:p-7">
              <div className="mb-5 flex items-start gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-violet-400/10 text-violet-200">
                  <MessageCircle aria-hidden="true" size={20} />
                </div>
                <div>
                  <h2 id="channels-title" className="font-bold text-white">قنوات التواصل المفضلة</h2>
                  <p className="mt-1 text-sm leading-6 text-slate-300">
                    اختر قناة واحدة على الأقل لتصلك عبرها رسائل المتابعة.
                  </p>
                </div>
              </div>
              <fieldset>
                <legend className="sr-only">قنوات التواصل</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {channels.map(({ value, label, description, Icon }) => {
                    const selected = preferences.channels.includes(value);
                    return (
                      <label
                        key={value}
                        className={`group flex min-h-20 cursor-pointer items-center gap-3 rounded-2xl border p-4 transition focus-within:ring-2 focus-within:ring-cyan-300/70 ${
                          selected
                            ? 'border-cyan-300/40 bg-cyan-300/[0.07]'
                            : 'border-white/10 bg-slate-950/30 hover:border-white/20 hover:bg-white/[0.03]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="peer sr-only"
                          checked={selected}
                          onChange={() => toggleChannel(value)}
                        />
                        <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${selected ? 'bg-cyan-300/10 text-cyan-200' : 'bg-white/5 text-slate-400'}`}>
                          <Icon aria-hidden="true" size={19} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-slate-100">{label}</span>
                          <span className="mt-1 block text-xs text-slate-400">{description}</span>
                        </span>
                        <span className={`flex size-5 shrink-0 items-center justify-center rounded-md border ${
                          selected ? 'border-cyan-300 bg-cyan-300 text-slate-950' : 'border-slate-600 bg-slate-950'
                        }`}>
                          {selected && <Check aria-hidden="true" size={14} strokeWidth={3} />}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <p className="mt-4 text-xs leading-5 text-slate-400">
                يجب إبقاء قناة واحدة مختارة على الأقل. استخدم مفتاح تذكيرات العيادة لإيقاف رسائل المتابعة.
              </p>
            </section>

            <section aria-labelledby="dnd-title" className="rounded-3xl border border-white/10 bg-slate-900/75 p-5 shadow-xl shadow-slate-950/20 sm:p-7">
              <div className="flex items-start gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-400/10 text-amber-200">
                  <Clock3 aria-hidden="true" size={20} />
                </div>
                <div>
                  <h2 id="dnd-title" className="font-bold text-white">وقت عدم الإزعاج</h2>
                  <p className="mt-1 text-sm leading-6 text-slate-300">
                    لن نرسل رسائل المتابعة خلال الفترة التي تحددها هنا.
                  </p>
                </div>
              </div>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <label className="grid gap-2 text-sm font-medium text-slate-200">
                  يبدأ عند
                  <input
                    type="time"
                    dir="ltr"
                    value={preferences.dnd_start ?? ''}
                    onChange={(event) => {
                      setPreferences((current) => ({ ...current, dnd_start: event.target.value || null }));
                      setSaved(false);
                      setError(null);
                    }}
                    className="min-h-12 w-full rounded-xl border border-white/10 bg-slate-950/60 px-4 text-left text-white outline-none transition focus:border-cyan-300/50 focus:ring-2 focus:ring-cyan-300/15 [color-scheme:dark]"
                  />
                </label>
                <label className="grid gap-2 text-sm font-medium text-slate-200">
                  ينتهي عند
                  <input
                    type="time"
                    dir="ltr"
                    value={preferences.dnd_end ?? ''}
                    onChange={(event) => {
                      setPreferences((current) => ({ ...current, dnd_end: event.target.value || null }));
                      setSaved(false);
                      setError(null);
                    }}
                    className="min-h-12 w-full rounded-xl border border-white/10 bg-slate-950/60 px-4 text-left text-white outline-none transition focus:border-cyan-300/50 focus:ring-2 focus:ring-cyan-300/15 [color-scheme:dark]"
                  />
                </label>
              </div>
              <div className="mt-4 flex items-start gap-2 rounded-2xl bg-white/[0.035] p-3 text-xs leading-5 text-slate-400">
                <Info aria-hidden="true" className="mt-0.5 shrink-0 text-amber-200" size={16} />
                <p>أدخل وقت البداية والنهاية معاً. يمكنك اختيار فترة ليلية مثل 22:00 إلى 07:00.</p>
              </div>
            </section>

            <div className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-slate-900/75 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
              <div aria-live="polite">
                {error && (
                  <p role="alert" className="flex items-center gap-2 text-sm text-rose-200">
                    <AlertCircle aria-hidden="true" size={17} />
                    {error}
                  </p>
                )}
                {saved && !error && (
                  <p role="status" className="flex items-center gap-2 text-sm text-emerald-200">
                    <CheckCircle2 aria-hidden="true" size={17} />
                    تم حفظ تفضيلاتك بنجاح.
                  </p>
                )}
                {!error && !saved && <p className="text-xs text-slate-400">لن تُحفظ التغييرات حتى تضغط حفظ.</p>}
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-cyan-300 to-emerald-300 px-5 text-sm font-bold text-slate-950 shadow-lg shadow-cyan-950/20 transition hover:brightness-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
              >
                {saving ? <Loader2 aria-hidden="true" className="animate-spin" size={18} /> : <Check aria-hidden="true" size={18} />}
                {saving ? 'جارٍ الحفظ…' : 'حفظ التفضيلات'}
              </button>
            </div>
          </form>
        )}

        <section aria-labelledby="push-preferences-title" className="mt-5 rounded-3xl border border-cyan-300/15 bg-slate-900/75 p-5 shadow-xl shadow-slate-950/20 sm:p-7">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-cyan-300/10 text-cyan-200">
                <Smartphone aria-hidden="true" size={20} />
              </div>
              <div>
                <h2 id="push-preferences-title" className="font-bold text-white">إشعارات Push على هذا الجهاز</h2>
                <p className="mt-1 text-sm leading-6 text-slate-300">
                  تنبيهات مباشرة على جهازك عند اقتراب موعدك.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-slate-950/30 px-4 py-3 sm:min-w-48">
              <span className="text-sm font-semibold text-slate-200">{pushEnabled ? 'مفعّلة' : 'متوقفة'}</span>
              <ToggleSwitch
                checked={pushEnabled}
                label="إشعارات Push على هذا الجهاز"
                disabled={pushLoading || pushBusy || !pushSupported}
                onChange={togglePush}
              />
            </div>
          </div>

          <div className="mt-5 border-t border-white/10 pt-4">
            {pushLoading && (
              <p role="status" className="flex items-center gap-2 text-sm text-slate-400">
                <Loader2 aria-hidden="true" className="animate-spin" size={16} />
                جارٍ التحقق من دعم Push…
              </p>
            )}
            {!pushLoading && !pushSupported && (
              <p className="flex items-start gap-2 text-sm leading-6 text-slate-400">
                <Info aria-hidden="true" className="mt-1 shrink-0" size={16} />
                Push غير مدعوم في هذا المتصفح أو يتطلب اتصالاً آمناً (HTTPS).
              </p>
            )}
            {pushPermission === 'denied' && (
              <p className="mt-3 flex items-start gap-2 text-sm leading-6 text-amber-200">
                <AlertCircle aria-hidden="true" className="mt-1 shrink-0" size={16} />
                الإشعارات محظورة من إعدادات المتصفح. اسمح بها من إعدادات الموقع أولاً.
              </p>
            )}
            {pushBusy && (
              <p role="status" className="mt-3 flex items-center gap-2 text-sm text-slate-400">
                <Loader2 aria-hidden="true" className="animate-spin" size={16} />
                جارٍ تحديث إعداد Push…
              </p>
            )}
            {pushError && <p role="alert" className="mt-3 text-sm text-rose-200">{pushError}</p>}
            {pushMessage && (
              <p role="status" className="mt-3 flex items-center gap-2 text-sm text-emerald-200">
                <CheckCircle2 aria-hidden="true" size={16} />
                {pushMessage}
              </p>
            )}
            <p className="mt-3 text-xs leading-5 text-slate-400">
              يتطلب التفعيل إذناً من المتصفح ووجود موعد قادم لربط الاشتراك بحسابك. إعداد Push مستقل عن قنوات الرسائل أعلاه.
            </p>
          </div>
        </section>

        <p className="mt-6 flex items-start gap-2 px-1 text-xs leading-5 text-slate-500">
          <ShieldCheck aria-hidden="true" className="mt-0.5 shrink-0" size={15} />
          تُحفظ تفضيلاتك لحساب المراجع، بينما يبقى اشتراك Push خاصاً بهذا الجهاز والمتصفح.
        </p>
      </div>
    </main>
  );
}
