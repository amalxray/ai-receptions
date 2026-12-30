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
import AiXrayAnalyzer from '@/components/features/AiXrayAnalyzer';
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
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [flipX, setFlipX] = useState(false);
  const [flipY, setFlipY] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(initialAnalysisOpen);
  const [autoStartAnalysis, setAutoStartAnalysis] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const hasAutoStartedRef = useRef(false);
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
      // Fetch blob for analysis (no new storage upload)
      try {
        const res = await fetch(url, { mode: 'cors', cache: 'no-store' });
        if (res.ok) {
          const blob = await res.blob();
          if (blob.size) setImageFile(new File([blob], filename, { type: blob.type }));
        }
      } catch {}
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

  const panRef = useRef<{ x: number; y: number; dragging: boolean; startX: number; startY: number } | null>(null);

  const onPanStart = useCallback((e: React.PointerEvent<HTMLImageElement>) => {
    if (zoom <= 1) return;
    panRef.current = {
      x: e.clientX,
      y: e.clientY,
      dragging: true,
      startX: panX,
      startY: panY,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }, [panX, panY, zoom]);

  const onPanMove = useCallback((e: React.PointerEvent<HTMLImageElement>) => {
    const p = panRef.current;
    if (!p?.dragging) return;
    setPanX(p.startX + (e.clientX - p.x));
    setPanY(p.startY + (e.clientY - p.y));
  }, []);

  const onPanEnd = useCallback((e: React.PointerEvent<HTMLImageElement>) => {
    panRef.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  }, []);

  const resetView = useCallback(() => {
    setBrightness(100);
    setContrast(100);
    setFlipX(false);
    setFlipY(false);
    setZoom(1);
    setPanX(0);
    setPanY(0);
    if (imgRef.current) {
      imgRef.current.style.transform = '';
      imgRef.current.style.filter = '';
    }
  }, []);

  const cssFilter = `brightness(${brightness}%) contrast(${contrast}%)`;
  const cssTransform = `scale(${zoom}) translate(${panX}px, ${panY}px) scaleX(${flipX ? -1 : 1}) scaleY(${flipY ? -1 : 1})`;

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
            onClick={() => {
              setAnalysisOpen(true);
              if (!hasAutoStartedRef.current) {
                hasAutoStartedRef.current = true;
                setAutoStartAnalysis(true);
              }
            }}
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

      {/* Single image element shared by view and analysis */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-2">
        <h3 className="text-sm font-bold text-slate-100">
          {analysisOpen ? t('patientRecord.panoramaAnalysis') : filename}
        </h3>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setAutoStartAnalysis(!analysisOpen);
              setAnalysisOpen((v) => !v);
            }}
            className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20"
          >
            {analysisOpen ? t('patientRecord.closeAnalysis') : t('patientRecord.openAnalysisTool')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition"
            aria-label={t('patientRecord.closeViewer')}
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-hidden bg-slate-950">
        {imageUrl ? (
          <AiXrayAnalyzer
            clinicId={clinicId}
            patientId={patientId}
            medicalFileId={medicalFileId}
            authHeaders={authHeaders}
            imageUrl={imageUrl}
            imageFile={imageFile ?? undefined}
            imageAlt={filename}
            viewOnly={!analysisOpen}
            onAnalyzeRequest={() => {
              setAutoStartAnalysis(true);
              setAnalysisOpen(true);
            }}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-slate-400">
            {loading ? '...' : error ?? ''}
          </div>
        )}
      </div>
    </div>
  );
}
