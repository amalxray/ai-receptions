'use client';

import { useEffect, useState } from 'react';

type Props = { clinicId: string; appointmentId: string };

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function decodeBase64Url(value: string) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const binary = window.atob(value.replace(/-/g, '+').replace(/_/g, '/') + padding);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function pushErrorMessage(code: string | undefined, fallback: string) {
  switch (code) {
    case 'CLINIC_NOT_FOUND': return 'العيادة غير موجودة أو غير متاحة.';
    case 'APPOINTMENT_NOT_FOUND': return 'الموعد غير موجود أو انتهت صلاحيته.';
    case 'PATIENT_NOT_LINKED': return 'لا يوجد مريض مرتبط بهذا الموعد.';
    case 'ENDPOINT_OWNED_BY_OTHER_PATIENT': return 'هذا الجهاز مرتبط بمريض آخر — تواصل مع العيادة.';
    case 'SUBSCRIPTION_DB_ERROR': return 'تعذر حفظ الاشتراك في قاعدة البيانات. حاول لاحقاً.';
    case 'INVALID_PUSH_SUBSCRIPTION': return 'بيانات اشتراك الإشعارات غير صالحة.';
    default: return fallback;
  }
}

export default function EnablePushNotifications({ clinicId, appointmentId }: Props) {
  const declinedKey = `web_push_declined:${clinicId}:${appointmentId}`;
  const [standalone, setStandalone] = useState(false);
  const [iosInstallHint, setIosInstallHint] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [available, setAvailable] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    setMounted(true);
    const standaloneMode = isStandalone();
    setStandalone(standaloneMode);
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!standaloneMode && ios) {
      setIosInstallHint(true);
      return;
    }
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return;
    setDeclined(window.localStorage.getItem(declinedKey) === '1');
    setAvailable(true);
    void navigator.serviceWorker.ready.then(async (registration) => {
      const subscription = await registration.pushManager.getSubscription();
      setEnabled(Boolean(subscription));
    });
  }, [declinedKey]);

  if (!mounted) return null;
  if (!standalone && iosInstallHint) {
    return iosInstallHint ? (
      <div className="mt-4 rounded-2xl border border-slate-700 bg-slate-900/70 p-4 text-right text-sm text-slate-300">
        أضف هذه الصفحة إلى الشاشة الرئيسية أولاً، ثم افتحها من التطبيق وفعّل تذكيرات الموعد.
      </div>
    ) : null;
  }
  if (!available) return null;
  if (declined) {
    return (
      <div className="mt-4 rounded-2xl border border-slate-700 bg-slate-900/70 p-4 text-right">
        <p className="text-xs text-slate-400">إشعارات التذكير متوقفة لهذا الجهاز.</p>
        <button type="button" onClick={() => { window.localStorage.removeItem(declinedKey); setDeclined(false); setMessage(''); }} className="mt-2 text-xs text-slate-300 underline">
          إعادة تفعيل الإشعارات
        </button>
      </div>
    );
  }

  const enable = async () => {
    setBusy(true);
    setMessage('');
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('لم يتم السماح بالإشعارات');
      const keyResponse = await fetch('/api/public/push/vapid-public-key');
      const keyBody = await keyResponse.json();
      if (!keyResponse.ok || !keyBody.data?.public_key) throw new Error('الإشعارات غير مهيأة حالياً');
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeBase64Url(keyBody.data.public_key) });
      const response = await fetch('/api/public/push/subscribe', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinic_id: clinicId, appointment_id: appointmentId, subscription: subscription.toJSON(), user_agent: navigator.userAgent }),
      });
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(pushErrorMessage(errorBody?.code, 'تعذر حفظ إعداد الإشعارات'));
      }
      setEnabled(true);
      setMessage('الإشعارات مفعّلة');
    } catch (error) {
      if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
        window.localStorage.setItem(declinedKey, '1');
        setDeclined(true);
      }
      if (error instanceof Error && error.message.includes('لم يتم السماح')) window.localStorage.setItem(declinedKey, '1');
      setMessage(error instanceof Error ? error.message : 'تعذر تفعيل الإشعارات');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 rounded-2xl border border-cyan-400/30 bg-cyan-500/10 p-4 text-right">
      <p className="text-sm font-semibold text-white">هل تريد تذكيراً بموعدك؟</p>
      <p className="mt-1 text-xs text-slate-300">{enabled ? 'الإشعارات مفعّلة لهذا الجهاز.' : 'فعّل إشعارات الموعد على هذا الجهاز.'}</p>
      {!enabled && <button type="button" onClick={() => void enable()} disabled={busy} className="mt-3 rounded-full bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">{busy ? 'جارٍ التفعيل…' : 'نعم، ذكّرني'}</button>}
      {message && <p role="status" className="mt-2 text-xs text-cyan-200">{message}</p>}
      {!enabled && window.localStorage.getItem(declinedKey) === '1' && <button type="button" onClick={() => { window.localStorage.removeItem(declinedKey); setMessage(''); }} className="mt-2 text-xs text-slate-400 underline">إعادة تفعيل الإشعارات</button>}
    </div>
  );
}
