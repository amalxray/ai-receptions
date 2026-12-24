'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Bell } from 'lucide-react';

type PlatformNotification = {
  id: string;
  type: string;
  title: string;
  message: string | null;
  link: string | null;
  created_at: string;
};

export default function AdminNotificationBell() {
  const [notifications, setNotifications] = useState<PlatformNotification[]>([]);
  const [open, setOpen] = useState(false);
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
    }
  }, []);

  useEffect(() => {
    void load();
    const intervalId = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(intervalId);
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
      setError(null);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'تعذر تحديث الإشعار.');
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={`الإشعارات غير المقروءة: ${notifications.length}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="relative grid h-10 w-10 place-items-center rounded-xl border border-slate-700 bg-slate-950/60 text-slate-300 transition hover:border-amber-400/50 hover:text-white"
      >
        <Bell className="h-5 w-5" />
        {notifications.length > 0 && (
          <span className="absolute -left-1 -top-1 min-w-5 rounded-full bg-rose-500 px-1 text-center text-[10px] font-bold leading-5 text-white">
            {notifications.length > 99 ? '99+' : notifications.length}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute left-0 top-12 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-700 bg-slate-900 p-3 shadow-2xl">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">الإشعارات</h2>
            <span className="text-xs text-slate-400">{notifications.length} غير مقروء</span>
          </div>
          {error && <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p>}
          {notifications.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">لا توجد إشعارات جديدة.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-800">
              {notifications.slice(0, 5).map((notification) => {
                const href = notification.link?.startsWith('/') && !notification.link.startsWith('//')
                  ? notification.link
                  : '/admin/articles';
                return (
                  <li key={notification.id} className="py-2">
                    <Link
                      href={href}
                      onClick={() => {
                        setOpen(false);
                        void markRead(notification.id);
                      }}
                      className="block rounded-lg p-2 hover:bg-slate-800"
                    >
                      <span className="block text-sm font-medium text-slate-100">{notification.title}</span>
                      {notification.message && <span className="mt-1 block line-clamp-2 text-xs text-slate-400">{notification.message}</span>}
                      <time className="mt-1 block text-[10px] text-slate-500">
                        {new Date(notification.created_at).toLocaleString('ar')}
                      </time>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <Link
            href="/admin/notifications/inbox"
            onClick={() => setOpen(false)}
            className="mt-2 block rounded-lg border-t border-slate-800 pt-3 text-center text-xs font-semibold text-amber-200 hover:text-amber-100"
          >
            عرض الكل
          </Link>
        </div>
      )}
    </div>
  );
}
