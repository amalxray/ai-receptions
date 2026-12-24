'use client';

import Image from 'next/image';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  FileImage,
  FileText,
  ImagePlus,
  ListChecks,
  Network,
  Palette,
  ScanLine,
  Stethoscope,
  Upload,
  UserRound,
} from 'lucide-react';
import {
  canUploadImagingImage,
  createDefaultImagingMedia,
  IMAGING_MEDIA_SPECS,
  type ImagingMediaKey,
  type LandingPageMedia,
} from '@/lib/landing/imaging-media';

const ICONS: Record<ImagingMediaKey, typeof FileImage> = {
  imaging_hero: UserRound,
  imaging_problem: AlertTriangle,
  imaging_diagram: Network,
  imaging_preview: ScanLine,
  imaging_tab_overview: UserRound,
  imaging_tab_panorama: ScanLine,
  imaging_tab_cbct: ScanLine,
  imaging_tab_report: FileText,
  imaging_tab_treatment: ListChecks,
  imaging_panorama_preview: ScanLine,
  imaging_cbct_preview: ScanLine,
  imaging_for_clinics: Stethoscope,
  imaging_for_centers: ScanLine,
  imaging_cta_bg: Palette,
  imaging_ai_analysis: BrainCircuit,
};

function defaultMedia(): LandingPageMedia[] {
  return Object.values(createDefaultImagingMedia());
}

function MediaThumbnail({ item }: { item: LandingPageMedia }) {
  const Icon = ICONS[item.section_key];
  if (item.image_url) {
    return (
      <div className="relative aspect-[16/7] overflow-hidden rounded-xl border border-slate-700 bg-slate-950">
        <Image src={item.image_url} alt={item.alt_text} fill sizes="(max-width: 768px) 100vw, 600px" className="object-cover" />
      </div>
    );
  }
  if (item.section_key === 'imaging_ai_analysis') {
    return (
      <div className="relative aspect-[16/7] overflow-hidden rounded-xl border border-slate-700 bg-slate-950">
        <Image
          src="/imaging/imaging_ai_analysis.svg"
          alt={item.alt_text}
          fill
          sizes="(max-width: 768px) 100vw, 600px"
          unoptimized
          className="object-contain"
        />
      </div>
    );
  }
  return (
    <div className="relative grid aspect-[16/7] place-items-center overflow-hidden rounded-xl border border-slate-700 bg-gradient-to-br from-violet-950 via-slate-900 to-cyan-950">
      <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(circle_at_25%_30%,rgba(34,211,238,.18),transparent_35%),radial-gradient(circle_at_75%_70%,rgba(139,92,246,.2),transparent_40%)]" />
      <div className="relative flex flex-col items-center gap-2 text-cyan-100/80">
        <Icon className="h-10 w-10" aria-hidden="true" />
        <span className="text-xs font-semibold">المعاينة الافتراضية — لا توجد صورة مرفوعة</span>
      </div>
      {item.section_key === 'imaging_for_clinics' && (
        <span className="absolute bottom-3 right-4 text-4xl" aria-hidden="true">🦷</span>
      )}
      {item.section_key === 'imaging_for_centers' && (
        <span className="absolute bottom-3 right-4 text-4xl" aria-hidden="true">🩻</span>
      )}
    </div>
  );
}

export default function ImagingMediaManager() {
  const [media, setMedia] = useState<LandingPageMedia[]>(defaultMedia);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<ImagingMediaKey | null>(null);
  const [dirtyKeys, setDirtyKeys] = useState<Set<ImagingMediaKey>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadMedia = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/admin/landing-page/imaging/media', { cache: 'no-store' });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error ?? `تعذر تحميل الصور (${response.status})`);
      setMedia(body.data as LandingPageMedia[]);
      setDirtyKeys(new Set());
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'تعذر تحميل صور صفحة الأشعة');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMedia();
  }, [loadMedia]);

  const updateMedia = (key: ImagingMediaKey, patch: Partial<LandingPageMedia>) => {
    setMedia((current) => current.map((item) => item.section_key === key ? { ...item, ...patch } : item));
    setDirtyKeys((current) => new Set(current).add(key));
    setSuccess(null);
  };

  const uploadImage = async (key: ImagingMediaKey, file: File | undefined) => {
    if (!file) return;
    if (!canUploadImagingImage(file.type, file.size)) {
      setError('اختر WebP أو AVIF أو PNG أو JPG بحجم أقل من 2 ميجابايت.');
      return;
    }

    setUploadingKey(key);
    setError(null);
    setSuccess(null);
    try {
      const form = new FormData();
      form.append('section_key', key);
      form.append('file', file);
      const response = await fetch('/api/admin/landing-page/imaging/upload', {
        method: 'POST',
        body: form,
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.data?.url) {
        throw new Error(body?.error ?? `تعذر رفع الصورة (${response.status})`);
      }
      updateMedia(key, { image_url: body.data.url, is_active: true });
      setSuccess('تم رفع الصورة. اضغط «حفظ الكل» لنشر إعداداتها.');
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'تعذر رفع الصورة');
    } finally {
      setUploadingKey(null);
    }
  };

  const saveAll = async () => {
    const changedMedia = media.filter((item) => dirtyKeys.has(item.section_key));
    if (changedMedia.length === 0) {
      setSuccess('لا توجد تغييرات لحفظها.');
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch('/api/admin/landing-page/imaging/media', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ media: changedMedia }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error ?? `تعذر حفظ الصور (${response.status})`);
      setDirtyKeys(new Set());
      setSuccess('تم حفظ التغييرات بنجاح.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'تعذر حفظ إعدادات الصور');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-[2rem] border border-slate-800 bg-slate-900/90 p-5 sm:p-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-cyan-300">محتوى المنصة / الأشعة</p>
          <h1 className="mt-2 text-2xl font-black text-white">إدارة صور صفحة الأشعة</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
            ارفع WebP أو AVIF أو PNG أو JPG بأقل من 2 ميجابايت. عند عدم وجود صورة، تظهر المعاينة الافتراضية.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/imaging"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-full border border-slate-600 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-cyan-400 hover:text-white"
          >
            معاينة الصفحة
          </a>
          <button
            type="button"
            onClick={() => void saveAll()}
            disabled={saving || loading || uploadingKey !== null || dirtyKeys.size === 0}
            className="inline-flex items-center gap-2 rounded-full bg-violet-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'جارٍ الحفظ...' : 'حفظ الكل'}
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="mt-5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          {error}
        </div>
      )}
      {success && (
        <p role="status" className="mt-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">
          {success}
        </p>
      )}
      {loading && <p className="mt-5 text-sm text-slate-400">جارٍ تحميل إعدادات الصور...</p>}

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        {IMAGING_MEDIA_SPECS.map((spec) => {
          const item = media.find((entry) => entry.section_key === spec.section_key)
            ?? { section_key: spec.section_key, image_url: null, alt_text: spec.alt_text, is_active: true };
          return (
            <article key={spec.section_key} className="rounded-2xl border border-slate-700 bg-slate-950/60 p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold text-white">{spec.label}</h2>
                  <p className="mt-1 text-xs leading-5 text-slate-400">{spec.description}</p>
                  <code className="mt-1 block text-[11px] text-cyan-300/80" dir="ltr">{spec.section_key}</code>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-300">
                  <input
                    type="checkbox"
                    checked={item.is_active}
                    onChange={(event) => updateMedia(spec.section_key, { is_active: event.target.checked })}
                    className="h-4 w-4 accent-cyan-400"
                  />
                  {item.is_active ? 'مفعّلة' : 'معطّلة'}
                </label>
              </div>

              <MediaThumbnail item={item} />

              <label className="mt-4 block text-xs font-semibold text-slate-300">
                النص البديل (alt)
                <input
                  type="text"
                  value={item.alt_text}
                  maxLength={300}
                  onChange={(event) => updateMedia(spec.section_key, { alt_text: event.target.value })}
                  className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white outline-none transition focus:border-cyan-400"
                  dir="rtl"
                />
              </label>

              <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-full border border-slate-600 px-4 py-2 text-xs font-bold text-slate-200 transition hover:border-cyan-400 hover:text-white">
                <input
                  type="file"
                  accept=".webp,.avif,.png,.jpg,.jpeg,image/webp,image/avif,image/png,image/jpeg"
                  className="sr-only"
                  disabled={uploadingKey !== null}
                  onChange={(event) => {
                    void uploadImage(spec.section_key, event.target.files?.[0]);
                    event.currentTarget.value = '';
                  }}
                />
                {uploadingKey === spec.section_key ? (
                  <Upload className="h-4 w-4 animate-pulse" aria-hidden="true" />
                ) : (
                  <ImagePlus className="h-4 w-4" aria-hidden="true" />
                )}
                {uploadingKey === spec.section_key ? 'جارٍ الرفع...' : item.image_url ? 'استبدال' : 'رفع صورة'}
              </label>
            </article>
          );
        })}
      </div>

      <div className="mt-6 flex justify-end">
        <button
          type="button"
          onClick={() => void saveAll()}
          disabled={saving || loading || uploadingKey !== null || dirtyKeys.size === 0}
          className="rounded-full bg-violet-600 px-6 py-3 text-sm font-bold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? 'جارٍ الحفظ...' : 'حفظ الكل'}
        </button>
      </div>
    </section>
  );
}
