'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Facebook, Link2, MessageCircle, Send, Share2, Twitter } from 'lucide-react';

type ShareVideoButtonProps = {
  src: string;
  title?: string | null;
};

function openShareWindow(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer');
}

function getPageShareUrl(fallbackUrl: string) {
  if (typeof window === 'undefined') return fallbackUrl;
  return `${window.location.origin}${window.location.pathname}`;
}

function copyWithExecCommand(value: string) {
  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '0';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);

  try {
    return document.execCommand('copy');
  } finally {
    textarea.remove();
  }
}

async function copyText(value: string) {
  if (!value.trim()) return false;

  try {
    if (navigator.clipboard?.writeText) {
      await Promise.race([
        navigator.clipboard.writeText(value),
        new Promise<never>((_, reject) => {
          window.setTimeout(() => reject(new Error('Clipboard API timeout')), 1_000);
        }),
      ]);
      return true;
    }
  } catch {
    // Fall through to the synchronous legacy clipboard API.
  }

  return copyWithExecCommand(value);
}

export default function ShareVideoButton({ src, title }: ShareVideoButtonProps) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [sharing, setSharing] = useState(false);
  const [canUseSystemShare, setCanUseSystemShare] = useState(false);
  const messageTimer = useRef<number | null>(null);

  useEffect(() => {
    if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return;

    try {
      const probe = new File([''], 'video.mp4', { type: 'video/mp4' });
      setCanUseSystemShare(navigator.canShare({ files: [probe] }));
    } catch {
      setCanUseSystemShare(false);
    }
  }, []);

  useEffect(() => () => {
    if (messageTimer.current) window.clearTimeout(messageTimer.current);
  }, []);

  const showMessage = (nextMessage: string) => {
    setMessage(nextMessage);
    if (messageTimer.current) window.clearTimeout(messageTimer.current);
    messageTimer.current = window.setTimeout(() => setMessage(''), 2_000);
  };

  const closeMenu = () => setOpen(false);

  const handleCopy = async () => {
    const url = getPageShareUrl(src).trim();
    if (!url) {
      showMessage('تعذر نسخ الرابط: الرابط فارغ');
      closeMenu();
      return;
    }

    try {
      const copied = await copyText(url);
      showMessage(copied ? 'تم نسخ الرابط' : 'تعذر نسخ الرابط');
    } catch {
      showMessage('تعذر نسخ الرابط');
    } finally {
      closeMenu();
    }
  };

  const handleSystemShare = async () => {
    setSharing(true);
    try {
      const response = await fetch(src);
      if (!response.ok) throw new Error(`تعذر تجهيز الفيديو للمشاركة (${response.status}).`);

      const blob = await response.blob();
      const extension = blob.type.includes('quicktime') ? 'mov' : blob.type.includes('webm') ? 'webm' : 'mp4';
      const mimeType = blob.type || (extension === 'mov' ? 'video/quicktime' : `video/${extension}`);
      const fileName = (title || 'video').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'video';
      const file = new File([blob], `${fileName}.${extension}`, { type: mimeType });

      if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function' || !navigator.canShare({ files: [file] })) {
        throw new Error('مشاركة الملفات غير مدعومة في هذا المتصفح.');
      }

      await navigator.share({ files: [file], title: title || fileName, text: title || undefined });
      showMessage('تمت مشاركة الفيديو');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        showMessage('تم إلغاء المشاركة');
      } else {
        showMessage(error instanceof Error ? error.message : 'تعذرت مشاركة الفيديو');
      }
    } finally {
      setSharing(false);
      closeMenu();
    }
  };

  const socialShare = () => getPageShareUrl(src);

  return (
    <div className="relative mt-3" dir="rtl" onClick={(event) => event.stopPropagation()}>
      <button
        type="button"
        title="مشاركة الفيديو"
        aria-label="مشاركة الفيديو"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="inline-flex items-center gap-2 rounded-full bg-cyan-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-cyan-700 focus:outline-none focus:ring-2 focus:ring-cyan-400 focus:ring-offset-2"
      >
        <Share2 className="h-4 w-4" aria-hidden="true" />
        مشاركة
      </button>

      {open && (
        <div
          role="menu"
          aria-label="خيارات مشاركة الفيديو"
          className="absolute right-0 z-20 mt-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 text-right shadow-xl"
        >
          <button
            type="button"
            role="menuitem"
            title="مشاركة الفيديو على فيسبوك"
            aria-label="مشاركة الفيديو على فيسبوك"
            onClick={() => { openShareWindow(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(socialShare())}`); closeMenu(); }}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-blue-50"
          >
            <Facebook className="h-4 w-4 text-blue-600" aria-hidden="true" />
            فيسبوك
          </button>
          <button
            type="button"
            role="menuitem"
            title="مشاركة الفيديو على واتساب"
            aria-label="مشاركة الفيديو على واتساب"
            onClick={() => { openShareWindow(`https://wa.me/?text=${encodeURIComponent(`شاهد هذا الفيديو: ${socialShare()}`)}`); closeMenu(); }}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-emerald-50"
          >
            <MessageCircle className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            واتساب
          </button>
          <button
            type="button"
            role="menuitem"
            title="نسخ رابط الفيديو"
            aria-label="نسخ رابط الفيديو"
            onClick={() => void handleCopy()}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
          >
            {message === 'تم نسخ الرابط' ? <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" /> : <Copy className="h-4 w-4 text-slate-600" aria-hidden="true" />}
            نسخ الرابط
          </button>
          <button
            type="button"
            role="menuitem"
            title="مشاركة الفيديو على X"
            aria-label="مشاركة الفيديو على X"
            onClick={() => { openShareWindow(`https://twitter.com/intent/tweet?url=${encodeURIComponent(socialShare())}`); closeMenu(); }}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
          >
            <Twitter className="h-4 w-4 text-slate-900" aria-hidden="true" />
            X (تويتر)
          </button>
          <button
            type="button"
            role="menuitem"
            title="مشاركة الفيديو على تيليجرام"
            aria-label="مشاركة الفيديو على تيليجرام"
            onClick={() => { openShareWindow(`https://t.me/share/url?url=${encodeURIComponent(socialShare())}`); closeMenu(); }}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-sky-50"
          >
            <Send className="h-4 w-4 text-sky-500" aria-hidden="true" />
            تيليجرام
          </button>
          {canUseSystemShare && (
            <button
              type="button"
              role="menuitem"
              title="مشاركة الفيديو عبر نظام الجهاز"
              aria-label="مشاركة الفيديو عبر نظام الجهاز"
              disabled={sharing}
              onClick={() => void handleSystemShare()}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-cyan-50 disabled:opacity-50"
            >
              <Link2 className="h-4 w-4 text-cyan-600" aria-hidden="true" />
              {sharing ? 'جارٍ تجهيز المشاركة…' : 'مشاركة النظام'}
            </button>
          )}
        </div>
      )}

      {message && <p role="status" className="mt-2 text-sm text-slate-600">{message}</p>}
    </div>
  );
}
