'use client';

import { useEffect, useState } from 'react';

type Props = { clinicId: string; patientId?: string | null };

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function decodeBase64Url(value: string) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const binary = window.atob(value.replace(/-/g, '+').replace(/_/g, '/') + padding);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export default function EnablePushNotifications({ clinicId, patientId = null }: Props) {
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!isStandalone() || !('Notification' in window) || !('serviceWorker' in navigator)) return;
    setAvailable(true);
    void navigator.serviceWorker.ready.then(async (registration) => {
      const subscription = await registration.pushManager.getSubscription();
      setEnabled(Boolean(subscription));
    });
  }, []);

  if (!available) return null;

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
        body: JSON.stringify({ clinic_id: clinicId, patient_id: patientId, subscription: subscription.toJSON(), user_agent: navigator.userAgent }),
      });
      if (!response.ok) throw new Error('تعذر حفظ إعداد الإشعارات');
      setEnabled(true);
      setMessage('الإشعارات مفعّلة');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'تعذر تفعيل الإشعارات');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 rounded-2xl border border-cyan-400/30 bg-cyan-500/10 p-4 text-right">
      <p className="text-sm font-semibold text-white">تذكيرات المواعيد</p>
      <p className="mt-1 text-xs text-slate-300">{enabled ? 'الإشعارات مفعّلة لهذا الجهاز.' : 'فعّل إشعارات الموعد على هذا الجهاز.'}</p>
      {!enabled && <button type="button" onClick={() => void enable()} disabled={busy} className="mt-3 rounded-full bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">{busy ? 'جارٍ التفعيل…' : 'تفعيل الإشعارات'}</button>}
      {message && <p role="status" className="mt-2 text-xs text-cyan-200">{message}</p>}
    </div>
  );
}
