'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { PRODUCTION_BASE_URL } from '@/lib/communications/links';

/** Share row: native share, WhatsApp, Facebook, X — with clipboard fallback. */
export default function ShareButtons({ url, title, compact = false }: { url: string; title: string; compact?: boolean }) {
  const t = useTranslations('publicPage');
  const [copied, setCopied] = useState(false);
  // Canonical domain for SSR/first paint, then the origin the visitor is
  // actually on. Never a stale build-time NEXT_PUBLIC_APP_URL value.
  const [base, setBase] = useState(PRODUCTION_BASE_URL);
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.origin) setBase(window.location.origin);
  }, []);
  const full = url.startsWith('http') ? url : `${base}${url}`;

  const share = async () => {
    if (navigator.share) {
      await navigator.share({ title, url: full }).catch(() => {});
    } else {
      await navigator.clipboard.writeText(full);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const btn = 'rounded-full bg-white/10 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/20 transition';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void share()} className={compact ? btn : 'rounded-full bg-cyan-500/20 px-4 py-1.5 text-xs font-bold text-cyan-200 hover:bg-cyan-500/30'}>
        {copied ? '✓ نُسخ الرابط' : `📤 ${t('share')}`}
      </button>
      <a href={`https://wa.me/?text=${encodeURIComponent(title + ' — ' + full)}`} target="_blank" rel="noopener noreferrer" className={btn}>💬 واتساب</a>
      <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(full)}`} target="_blank" rel="noopener noreferrer" className={btn}>📘 فيسبوك</a>
      <a href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(full)}`} target="_blank" rel="noopener noreferrer" className={btn}>🐦 X</a>
    </div>
  );
}
