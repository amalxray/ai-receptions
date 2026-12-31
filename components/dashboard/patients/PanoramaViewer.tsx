'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, Sparkles, X } from 'lucide-react';
import AiXrayAnalyzer from '@/components/features/AiXrayAnalyzer';
import { getCachedMedicalFileUrl } from '@/lib/services/medicalFileSignedUrlCache';

type PanoramaViewerProps = {
  clinicId: string;
  patientId: string;
  medicalFileId: string;
  filename: string;
  authHeaders: () => Promise<Record<string, string>>;
  visible: boolean;
  onClose: () => void;
};

export default function PanoramaViewer({
  clinicId,
  patientId,
  medicalFileId,
  filename,
  authHeaders,
  visible,
  onClose,
}: PanoramaViewerProps) {
  const t = useTranslations('dashboard');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imageFileError, setImageFileError] = useState<string | null>(null);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const requestIdRef = useRef(0);
  const currentFileKeyRef = useRef<string | null>(null);
  const loadedFileKeyRef = useRef<string | null>(null);
  const imageUrlFileKeyRef = useRef<string | null>(null);
  const loadingFileKeyRef = useRef<string | null>(null);
  const authHeadersRef = useRef(authHeaders);
  const filenameRef = useRef(filename);
  authHeadersRef.current = authHeaders;
  filenameRef.current = filename;

  const loadImage = useCallback(async (force = false) => {
    const fileKey = `${clinicId}:${medicalFileId}`;
    if (
      !force &&
      (loadedFileKeyRef.current === fileKey ||
        imageUrlFileKeyRef.current === fileKey ||
        loadingFileKeyRef.current === fileKey)
    ) {
      return;
    }

    if (currentFileKeyRef.current !== fileKey) {
      currentFileKeyRef.current = fileKey;
      loadedFileKeyRef.current = null;
      imageUrlFileKeyRef.current = null;
      setImageUrl(null);
      setImageFile(null);
      setAnalysisOpen(false);
      setRetryCount(0);
    }

    const requestId = ++requestIdRef.current;
    loadingFileKeyRef.current = fileKey;
    setLoading(true);
    setError(null);
    setImageFileError(null);
    let signedUrl: string | null = null;

    try {
      signedUrl = await getCachedMedicalFileUrl({
        fileId: medicalFileId,
        clinicId,
        variant: 'original',
        authHeaders: authHeadersRef.current,
      });
      if (requestId !== requestIdRef.current) return;
      imageUrlFileKeyRef.current = fileKey;
      setImageUrl(signedUrl);

      const response = await fetch(signedUrl, { mode: 'cors', cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`تعذر تحميل بيانات الصورة (HTTP ${response.status}).`);
      }
      const blob = await response.blob();
      if (!blob.size) throw new Error('ملف الصورة فارغ.');
      if (requestId !== requestIdRef.current) return;

      setImageFile(new File([blob], filenameRef.current, { type: blob.type }));
      loadedFileKeyRef.current = fileKey;
    } catch (caught) {
      if (requestId !== requestIdRef.current) return;
      const message =
        caught instanceof Error ? caught.message : 'تعذر تحميل صورة الأشعة.';
      if (signedUrl) setImageFileError(message);
      else setError(message);
    } finally {
      if (requestId === requestIdRef.current) {
        loadingFileKeyRef.current = null;
        setLoading(false);
      }
    }
  }, [clinicId, medicalFileId]);

  useEffect(() => {
    void loadImage();
    return () => {
      requestIdRef.current += 1;
      loadingFileKeyRef.current = null;
    };
  }, [loadImage]);

  const handleImageError = useCallback(() => {
    if (retryCount < 1) {
      setRetryCount((count) => count + 1);
      void loadImage(true);
      return;
    }
    imageUrlFileKeyRef.current = null;
    loadedFileKeyRef.current = null;
    setImageUrl(null);
    setImageFile(null);
    setError('تعذر عرض صورة الأشعة بعد إعادة المحاولة.');
  }, [loadImage, retryCount]);

  const content = loading && !imageUrl ? (
    <div className="py-8 text-center" role="status">
      <Loader2 className="mx-auto h-8 w-8 animate-spin text-cyan-400" />
    </div>
  ) : error && !imageUrl ? (
    <div className="flex flex-col items-center justify-center gap-4 p-6 text-center">
      <X className="h-10 w-10 text-rose-400" />
      <p className="text-sm font-bold text-rose-200" role="alert">{error}</p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => {
            setRetryCount(0);
            void loadImage(true);
          }}
          className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-4 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20"
        >
          إعادة المحاولة
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-700 bg-slate-800/60 px-4 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-slate-700"
        >
          إغلاق
        </button>
      </div>
    </div>
  ) : imageUrl ? (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/90 px-4 py-3">
        <span className="min-w-0 truncate text-sm font-semibold text-slate-200">{filename}</span>
        <div className="flex items-center gap-2">
          {imageFile && (
            <button
              type="button"
              onClick={() => setAnalysisOpen((open) => !open)}
              className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-bold text-cyan-200 transition hover:bg-cyan-500/20"
            >
              <Sparkles className="h-3 w-3" />
              <span>
                {analysisOpen
                  ? t('patientRecord.closeAnalysis')
                  : t('patientRecord.analyzeXray')}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-slate-700"
            aria-label={t('patientRecord.closeViewer')}
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </header>

      {loading && (
        <p className="px-4 py-2 text-xs text-cyan-200" role="status">
          جارٍ تجهيز صورة الأشعة…
        </p>
      )}
      {imageFileError && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-100" role="alert">
          <span>تعذر تجهيز الصورة للتحليل: {imageFileError}</span>
          <button
            type="button"
            onClick={() => void loadImage(true)}
            className="font-semibold underline"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      <div className="min-h-0 overflow-hidden bg-slate-950">
        <AiXrayAnalyzer
          clinicId={clinicId}
          patientId={patientId}
          medicalFileId={medicalFileId}
          authHeaders={authHeaders}
          imageUrl={imageUrl}
          imageFile={imageFile ?? undefined}
          imageAlt={filename}
          viewOnly={!analysisOpen}
          onImageError={handleImageError}
        />
      </div>
    </>
  ) : null;

  return (
    <section
      hidden={!visible}
      aria-hidden={!visible}
      className={`${visible ? '' : 'hidden'} relative mx-auto flex w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-950/95`}
      aria-label={t('patientRecord.panoramaAnalysis')}
    >
      {content}
    </section>
  );
}
