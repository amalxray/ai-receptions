'use client';

import { useState } from 'react';

export default function ShareVideoButton({
  src,
  title,
}: {
  src: string;
  title?: string | null;
}) {
  const [message, setMessage] = useState('');
  const [sharing, setSharing] = useState(false);

  const shareVideo = async () => {
    setSharing(true);
    setMessage('');
    try {
      const response = await fetch(src);
      if (!response.ok) throw new Error(`تعذر تنزيل ملف الفيديو للمشاركة (${response.status}).`);

      const blob = await response.blob();
      const extension = blob.type.includes('quicktime')
        ? 'mov'
        : blob.type.includes('webm')
          ? 'webm'
          : 'mp4';
      const mimeType = blob.type || (extension === 'mov' ? 'video/quicktime' : `video/${extension}`);
      const fileName = (title || 'video').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'video';
      const file = new File([blob], `${fileName}.${extension}`, { type: mimeType });
      let canShareFile = false;

      if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
        try {
          canShareFile = navigator.canShare({ files: [file] });
        } catch {
          canShareFile = false;
        }
      }

      if (canShareFile) {
        await navigator.share({ files: [file], title: title || fileName, text: title || undefined });
        setMessage('تمت مشاركة الفيديو.');
      } else {
        const downloadUrl = URL.createObjectURL(file);
        const anchor = document.createElement('a');
        anchor.href = downloadUrl;
        anchor.download = file.name;
        anchor.rel = 'noopener noreferrer';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 60_000);
        setMessage('لا يدعم هذا المتصفح مشاركة ملفات الفيديو مباشرة؛ تم تنزيل الملف لتتمكن من إرساله يدوياً.');
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        setMessage('تم إلغاء مشاركة الفيديو.');
      } else {
        setMessage(error instanceof Error ? `تعذرت مشاركة الفيديو: ${error.message}` : 'تعذرت مشاركة الفيديو.');
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => void shareVideo()}
        disabled={sharing}
        className="rounded-full bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-700 disabled:opacity-50"
      >
        {sharing ? 'جارٍ تجهيز الفيديو…' : '📤 مشاركة الفيديو'}
      </button>
      {message && <p role="status" className="mt-2 text-sm text-slate-600">{message}</p>}
    </div>
  );
}
