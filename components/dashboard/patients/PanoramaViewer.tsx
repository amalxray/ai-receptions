'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  FlipHorizontal,
  FlipVertical,
  Loader2,
  Maximize,
  Minimize,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Sparkles,
  Sun,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import PanoramaAiAnalysis from './PanoramaAiAnalysis';
import { getCachedMedicalFileUrl } from '@/lib/services/medicalFileSignedUrlCache';

type PanoramaViewerProps = {
  clinicId: string;
  patientId: string;
  medicalFileId: string;
  filename: string;
  authHeaders: () => Promise<Record<string, string>>;
  onClose: () => void;
  initialAnalysisOpen?: boolean;
  inline?: boolean;
};

export default function PanoramaViewer({
  clinicId,
  patientId,
  medicalFileId,
  filename,
  authHeaders,
  onClose,
  initialAnalysisOpen = false,
  inline = false,
}: PanoramaViewerProps) {
  const t = useTranslations('dashboard');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [flipX, setFlipX] = useState(false);
  const [flipY, setFlipY] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(initialAnalysisOpen);
  const imgRef = useRef<HTMLImageElement>(null);

  const [retryCount, setRetryCount] = useState(0);

  const loadImage = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const url = await getCachedMedicalFileUrl({
        fileId: medicalFileId,
        clinicId,
        variant: 'original',
        authHeaders,
      });
      setImageUrl(url);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'تعذر تحميل صورة البانوراما',
      );
    } finally {
      setLoading(false);
    }
  }, [clinicId, medicalFileId, authHeaders]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await loadImage();
      if (cancelled) return;
    })();
    return () => {
      cancelled = true;
    };
  }, [loadImage]);

  const handleImageError = useCallback(() => {
    if (retryCount < 1) {
      setRetryCount((c) => c + 1);
      void loadImage();
    } else {
      setError('تعذر تحميل صورة البانوراما');
    }
  }, [retryCount, loadImage]);

  const resetView = useCallback(() => {
    setBrightness(100);
    setContrast(100);
    setFlipX(false);
    setFlipY(false);
    if (imgRef.current) {
      imgRef.current.style.transform = '';
      imgRef.current.style.filter = '';
    }
  }, []);

  const cssFilter = `brightness(${brightness}%) contrast(${contrast}%)`;
  const cssTransform = `scaleX(${flipX ? -1 : 1}) scaleY(${flipY ? -1 : 1})`;

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950/95 flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950/95 flex flex-col items-center justify-center gap-4 p-6 text-center">
        <X className="h-10 w-10 text-rose-400" />
        <h3 className="text-lg font-bold text-slate-100">{error}</h3>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => { setRetryCount(0); void loadImage(); }}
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
    );
  }

  if (!imageUrl) {
    return null;
  }

  return (
    <div
      className={`${inline ? 'relative w-full' : 'fixed inset-0 z-50'} bg-slate-950/95 flex flex-col ${isFullscreen ? '' : 'items-center justify-center p-4'} sm:p-6 ${inline ? 'rounded-2xl border border-slate-800' : ''}`}
    >
      {/* Header controls */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-900/90 border-b border-slate-800 ${
          isFullscreen ? 'sticky top-0 z-10 backdrop-blur-sm' : ''
        }`}
      >
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-200">{filename}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAnalysisOpen(true)}
            className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-bold text-cyan-200 transition hover:bg-cyan-500/20 hover:border-cyan-500/60"
          >
            <Sparkles className="h-3 w-3" />
            <span>{t('patientRecord.analyzeXray')}</span>
          </button>

          <button
            type="button"
            onClick={resetView}
            className="rounded-lg border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition"
            title={t('patientRecord.resetView')}
          >
            <RefreshCw className="h-3 w-3 mr-1" />
            إعادة الضبط
          </button>

          <button
            type="button"
            onClick={() => setFlipX((p) => !p)}
            className="rounded-lg border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition"
            title={t('patientRecord.flipHorizontal')}
          >
            <FlipHorizontal className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={() => setFlipY((p) => !p)}
            className="rounded-lg border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition"
            title={t('patientRecord.flipVertical')}
          >
            <FlipVertical className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen((p) => !p)}
            className="rounded-lg border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition"
            title={t('patientRecord.toggleFullscreen')}
          >
            {isFullscreen ? <Minimize className="h-3 w-3" /> : <Maximize className="h-3 w-3" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Analysis panel (opens inside the viewer, same image) */}
      {analysisOpen && (
        <div className="absolute top-0 left-0 right-0 bottom-0 z-20 bg-slate-950/95 flex flex-col">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-100">
              {t('patientRecord.panoramaAnalysis')}
            </h3>
            <button
              type="button"
              onClick={() => setAnalysisOpen(false)}
              className="rounded-lg border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto bg-slate-950">
            <PanoramaAiAnalysis
              clinicId={clinicId}
              patientId={patientId}
              medicalFileId={medicalFileId}
              filename={filename}
              authHeaders={authHeaders}
            />
          </div>
        </div>
      )}

      {!analysisOpen && (
        <>
          {/* Image controls toolbar */}
          <div
            className={`flex flex-wrap items-center justify-center gap-2 px-4 py-2 bg-slate-900/90 border-b border-slate-800 ${
              isFullscreen ? 'sticky top-[48px] z-10 backdrop-blur-sm' : ''
            }`}
          >
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-slate-400">السطوع</span>
              <input
                type="range"
                min="0"
                max="200"
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                className="w-24 h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-cyan-500"
              />
            </div>

            <div className="flex items-center gap-1">
              <span className="text-[10px] text-slate-400">التباين</span>
              <input
                type="range"
                min="0"
                max="200"
                value={contrast}
                onChange={(e) => setContrast(Number(e.target.value))}
                className="w-24 h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-cyan-500"
              />
            </div>

        <button
          type="button"
          onClick={() => setBrightness(100)}
          className="rounded-lg border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition"
          title={t('patientRecord.resetBrightness')}
        >
          <Sun className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={() => setContrast(100)}
          className="rounded-lg border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition"
          title={t('patientRecord.resetContrast')}
        >
          <Sun className="h-3 w-3" />
        </button>
          </div>

          {/* Image area */}
          <div
            className={`relative flex-1 min-h-0 flex items-center justify-center bg-slate-950 overflow-hidden ${isFullscreen ? '' : 'max-h-[60vh]'}`}
          >
            <img
              ref={imgRef}
              src={imageUrl}
              alt={filename}
              className={`object-contain max-w-full max-h-full transition-none ${cssTransform}`}
              style={{ filter: cssFilter }}
              draggable={false}
              onError={handleImageError}
            />
          </div>

          {/* Zoom controls overlay */}
          <div className="absolute bottom-4 right-4 z-20 flex flex-col gap-1">
            <button
              type="button"
              className="rounded-lg border border-slate-700 bg-slate-800/90 px-2 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition"
              title={t('patientRecord.zoomIn')}
            >
              <ZoomIn className="h-3 w-3" />
            </button>
            <button
              type="button"
              className="rounded-lg border border-slate-700 bg-slate-800/90 px-2 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition"
              title={t('patientRecord.zoomOut')}
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={resetView}
              className="rounded-lg border border-slate-700 bg-slate-800/90 px-2 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition"
              title={t('patientRecord.resetView')}
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          </div>

          {/* Close backdrop click (modal only) */}
          {!inline && (
            <button
              type="button"
              onClick={onClose}
              className="absolute inset-0 z-0"
              aria-label={t('patientRecord.closeViewer')}
            />
          )}
        </>
      )}
    </div>
  );
}
