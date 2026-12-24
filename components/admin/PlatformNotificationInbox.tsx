'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

type PlatformNotification = {
  id: string;
  type: string;
  title: string;
  message: string | null;
  link: string | null;
  created_at: string;
};

export default function PlatformNotificationInbox() {
  const [notifications, setNotifications] = useState<PlatformNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/notifications');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'تعذر تحميل الإشعارات.');
      setNotifications((result.data ?? []) as PlatformNotification[]);
      setError(null);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'تعذر تحميل الإشعارات.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function markRead(id: string) {
    try {
      const response = await fetch('/api/admin/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'تعذر تحديث الإشعار.');
      setNotifications((current) => current.filter((notification) => notification.id !== id));
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'تعذر تحديث الإشعار.');
    }
  }

  return (
    <section className="rounded-[2rem] border border-slate-800 bg-slate-900/90 p-6">
      <h2 className="text-lg font-semibold text-white">🔔 صندوق الوارد</h2>
      <p className="mt-1 text-sm text-slate-400">الإشعارات غير المقروءة الخاصة بحساب المالك.</p>
      {error && <p role="alert" className="mt-3 rounded-xl bg-rose-500/10 p-3 text-sm text-rose-200">{error}</p>}
      {loading ? (
        <p className="mt-5 text-sm text-slate-400">جارٍ التحميل...</p>
      ) : notifications.length === 0 ? (
        <p className="mt-5 text-sm text-slate-400">لا توجد إشعارات غير مقروءة.</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-800">
          {notifications.map((notification) => (
            <li key={notification.id} className="flex flex-wrap items-start justify-between gap-3 py-4">
              <div>
                <p className="font-medium text-slate-100">{notification.title}</p>
                {notification.message && <p className="mt-1 text-sm text-slate-300">{notification.message}</p>}
                <time className="mt-2 block text-xs text-slate-500">
                  {new Date(notification.created_at).toLocaleString('ar')}
                </time>
              </div>
              <div className="flex gap-2">
                {notification.link?.startsWith('/') && !notification.link.startsWith('//') && (
                  <Link href={notification.link} className="rounded-full border border-amber-500/40 px-3 py-1 text-xs text-amber-200">
                    فتح
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void markRead(notification.id)}
                  className="rounded-full border border-slate-600 px-3 py-1 text-xs text-slate-300 hover:bg-slate-800"
                >
                  تعليم كمقروء
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
