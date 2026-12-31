'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, X } from 'lucide-react';
import AiXrayAnalyzer, {
  isPanoramaAnalysis,
  type PanoramaAnalysis,
  type SavedPanoramaAnnotations,
} from '@/components/features/AiXrayAnalyzer';
import { getCachedMedicalFileUrl } from '@/lib/services/medicalFileSignedUrlCache';

type PanoramaViewerProps = {
  clinicId: string;
  patientId: string;
  medicalFileId: string;
  filename: string;
  authHeaders: () => Promise<Record<string, string>>;
  manualStart?: boolean;
  mode?: 'view' | 'analysis';
  visible: boolean;
  onClose: () => void;
  onAnalyzeRequest?: () => void;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isSavedAnnotation(value: unknown): value is SavedPanoramaAnnotations['annotations'][number] {
  if (!isRecord(value)) return false;
  return (
    (value.tool === 'rectangle' || value.tool === 'circle' || value.tool === 'arrow') &&
    typeof value.x === 'number' &&
    Number.isFinite(value.x) &&
    typeof value.y === 'number' &&
    Number.isFinite(value.y) &&
    typeof value.width === 'number' &&
    Number.isFinite(value.width) &&
    typeof value.height === 'number' &&
    Number.isFinite(value.height) &&
    typeof value.flipX === 'boolean' &&
    typeof value.flipY === 'boolean' &&
    typeof value.className === 'string'
  );
}

function isSavedAnnotations(value: unknown): value is SavedPanoramaAnnotations {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.image_width === 'number' &&
    typeof value.image_height === 'number' &&
    typeof value.created_at === 'string' &&
    Array.isArray(value.annotations) &&
    value.annotations.every(isSavedAnnotation)
  );
}

export default function PanoramaViewer({
  clinicId,
  patientId,
  medicalFileId,
  filename,
  authHeaders,
  manualStart = true,
  mode = 'analysis',
  visible,
  onClose,
  onAnalyzeRequest,
}: PanoramaViewerProps) {
  const t = useTranslations('dashboard');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imageFileError, setImageFileError] = useState<string | null>(null);
  const [savedAnalysis, setSavedAnalysis] = useState<PanoramaAnalysis | null>(null);
  const [savedAnnotations, setSavedAnnotations] = useState<SavedPanoramaAnnotations | null>(null);
  const [analysisHistoryLoading, setAnalysisHistoryLoading] = useState(true);
  const [analysisHistoryFileId, setAnalysisHistoryFileId] = useState<string | null>(null);
  const [analysisHistoryError, setAnalysisHistoryError] = useState<string | null>(null);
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

      const response = await fetch(signedUrl, { mode: 'cors', cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`تعذر تحميل بيانات الصورة (HTTP ${response.status}).`);
      }
      const blob = await response.blob();
      if (!blob.size) throw new Error('ملف الصورة فارغ.');
      if (requestId !== requestIdRef.current) return;

      setImageFile(new File([blob], filenameRef.current, { type: blob.type }));
      setImageUrl(signedUrl);
      loadedFileKeyRef.current = fileKey;
    } catch (caught) {
      if (requestId !== requestIdRef.current) return;
      const message =
        caught instanceof Error ? caught.message : 'تعذر تحميل صورة الأشعة.';
      if (signedUrl) {
        setImageUrl(signedUrl);
        setImageFileError(message);
      } else {
        setError(message);
      }
    } finally {
      if (requestId === requestIdRef.current) {
        loadingFileKeyRef.current = null;
        setLoading(false);
      }
    }
  }, [clinicId, medicalFileId]);

  useEffect(() => {
    let active = true;
    setAnalysisHistoryLoading(true);
    setAnalysisHistoryFileId(null);
    setAnalysisHistoryError(null);
    setSavedAnalysis(null);
    setSavedAnnotations(null);

    void (async () => {
      try {
        const headers = await authHeadersRef.current();
        const params = new URLSearchParams({
          clinic_id: clinicId,
          patient_id: patientId,
          medical_file_id: medicalFileId,
        });
        const response = await fetch(
          `/api/ai/panorama-analyze/results?${params.toString()}`,
          { headers, cache: 'no-store' },
        );
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          const message =
            isRecord(payload) && typeof payload.error === 'string'
              ? payload.error
              : 'تعذر التحقق من نتائج تحليل الأشعة المحفوظة.';
          throw new Error(message);
        }
        if (!isRecord(payload) || !isRecord(payload.data)) {
          throw new Error('تعذر قراءة نتائج تحليل الأشعة المحفوظة.');
        }
        const analysisValue = payload.data.analysis;
        const annotationsValue = payload.data.annotations;
        let analysis: PanoramaAnalysis | null;
        let annotations: SavedPanoramaAnnotations | null;
        if (analysisValue === null) {
          analysis = null;
        } else if (isPanoramaAnalysis(analysisValue)) {
          analysis = analysisValue;
        } else {
          throw new Error('صيغة نتائج تحليل الأشعة المحفوظة غير صالحة.');
        }
        if (annotationsValue === null) {
          annotations = null;
        } else if (isSavedAnnotations(annotationsValue)) {
          annotations = annotationsValue;
        } else {
          throw new Error('صيغة نتائج تحليل الأشعة المحفوظة غير صالحة.');
        }
        if (!active) return;
        setSavedAnalysis(analysis);
        setSavedAnnotations(annotations);
        setAnalysisHistoryFileId(medicalFileId);
      } catch (caught) {
        if (!active) return;
        setAnalysisHistoryError(
          caught instanceof Error
            ? caught.message
            : 'تعذر التحقق من نتائج تحليل الأشعة المحفوظة.',
        );
        setAnalysisHistoryFileId(medicalFileId);
      } finally {
        if (active) setAnalysisHistoryLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [clinicId, medicalFileId, patientId]);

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
          {t('patientRecord.closeViewer')}
        </button>
      </div>
    </div>
  ) : imageUrl ? (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/90 px-4 py-3">
        <span className="min-w-0 truncate text-sm font-semibold text-slate-200">{filename}</span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-slate-700"
          aria-label={t('patientRecord.closeViewer')}
        >
          <X className="h-3 w-3" />
          <span className="sr-only">{t('patientRecord.closeAnalysis')}</span>
        </button>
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
          analysisHistoryFileId={analysisHistoryFileId}
          analysisHistoryLoading={analysisHistoryLoading}
          analysisHistoryError={analysisHistoryError}
          savedAnalysis={savedAnalysis}
          savedAnnotations={savedAnnotations}
          autoAnalyzeOnConsent
          manualStart={manualStart}
          viewOnly={mode === 'view'}
          onAnalyzeRequest={onAnalyzeRequest}
          onImageError={handleImageError}
        />
      </div>
    </>
  ) : null;

  return (
    <section
      hidden={!visible}
      aria-hidden={!visible}
      className={`${visible ? '' : 'hidden'} relative flex w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-950/95`}
      aria-label={t('patientRecord.panoramaAnalysis')}
    >
      {content}
    </section>
  );
}
