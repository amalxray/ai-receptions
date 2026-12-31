import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  detectFileCategory,
  formatFileSize,
  CATEGORY_METAS,
  inferMimeFromFilename,
  isAnalyzablePanoramaFile,
  resolveUploadFileType,
  type MedicalCategory,
} from '@/components/dashboard/patients/PatientMedicalFilesTab';
import { getAllMedicalSizeLimits, getMedicalSizeLimit } from '@/lib/services/medicalFiles';

/**
 * PATIENT MEDICAL FILES TAB tests.
 *
 * The tab is the clinic-side surface for radiology assets (panorama / CBCT /
 * DICOM / reports). It must:
 *  - bucket every file the server can persist into a colour-coded category,
 *  - never lose a file (unknown shapes fall back to `other`, not to nothing),
 *  - render human-readable sizes for study-grade files up to 2 GiB,
 *  - stay in sync with the validation ceilings in lib/services/medicalFiles.
 *
 * `getAllMedicalSizeLimits()` is the runtime source of truth for the persisted
 * `MedicalFileType` set (the API routes keep their zod enum private).
 */
const PERSISTED_FILE_TYPES = Object.keys(getAllMedicalSizeLimits());

describe('formatFileSize', () => {
  it('labels raw bytes below 1 KiB', () => {
    expect(formatFileSize(512)).toBe('512 B');
  });

  it('scales to KB / MB with sensible precision', () => {
    expect(formatFileSize(1024)).toBe('1 KB');
    expect(formatFileSize(1536)).toBe('2 KB');
    expect(formatFileSize(1024 * 1024)).toBe('1.0 MB');
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('renders study-grade files in GB (CBCT / DICOM studies)', () => {
    expect(formatFileSize(1024 * 1024 * 1024)).toBe('1.00 GB');
    expect(formatFileSize(2 * 1024 * 1024 * 1024)).toBe('2.00 GB');
    expect(formatFileSize(1536 * 1024 * 1024)).toBe('1.50 GB');
  });

  it('degrades gracefully for missing or nonsensical sizes', () => {
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(-1)).toBe('0 B');
    expect(formatFileSize(Number.NaN)).toBe('0 B');
  });
});

describe('detectFileCategory', () => {
  it('detects panorama studies from latin and arabic filename hints', () => {
    expect(detectFileCategory('image', 'panorama_2026.jpg', 'image/jpeg')).toBe('panorama');
    expect(detectFileCategory('image', 'PANO-01.png', 'image/png')).toBe('panorama');
    expect(detectFileCategory('image', 'opg_full.jpg', 'image/jpeg')).toBe('panorama');
    expect(detectFileCategory('image', 'صورة بانوراما.jpg', 'image/jpeg')).toBe('panorama');
    expect(detectFileCategory('image', 'panoramic-view.webp', 'image/webp')).toBe('panorama');
  });

  it('uses the explicitly stored clinical category before guessing from filename or MIME', () => {
    expect(detectFileCategory('image', 'patient-image-01.jpg', 'image/jpeg', 'panorama')).toBe('panorama');
    expect(detectFileCategory('image', 'panorama-old.jpg', 'image/jpeg', 'other')).toBe('other');
    expect(detectFileCategory('medical_image', 'scan.dcm', 'application/dicom', 'cbct')).toBe('cbct');
  });

  it('detects CBCT / 3D cone-beam studies', () => {
    expect(detectFileCategory('medical_image', 'cbct_lower_jaw.dcm', 'application/dicom')).toBe('cbct');
    expect(detectFileCategory('document', '3d reconstruction.zip', 'application/zip')).toBe('cbct');
    expect(detectFileCategory('document', 'دراسة مخروطي.zip', 'application/zip')).toBe('cbct');
    expect(detectFileCategory('document', 'cone beam study', 'application/octet-stream')).toBe('cbct');
  });

  it('detects DICOM by file type, extension, and MIME type', () => {
    expect(detectFileCategory('medical_image', 'mandible', 'application/octet-stream')).toBe('dicom');
    expect(detectFileCategory('document', 'series-001.dcm', 'application/octet-stream')).toBe('dicom');
    expect(detectFileCategory('document', 'study.bin', 'application/dicom')).toBe('dicom');
    expect(detectFileCategory('document', 'study.bin', 'APPLICATION/DICOM')).toBe('dicom');
  });

  it('detects medical reports from file type, MIME, latin and arabic names', () => {
    expect(detectFileCategory('pdf', 'anything.bin', 'application/octet-stream')).toBe('report');
    expect(detectFileCategory('medical_report', 'anything.bin', null)).toBe('report');
    expect(detectFileCategory('document', 'notes.txt', 'application/pdf')).toBe('report');
    expect(detectFileCategory('document', 'تقرير-الأشعة.pdf', 'application/pdf')).toBe('report');
    expect(detectFileCategory('image', 'blood_report.jpg', 'image/jpeg')).toBe('report');
  });

  it('falls back to `other` for plain images and documents — nothing is ever lost', () => {
    expect(detectFileCategory('image', 'intraoral_shot.jpg', 'image/jpeg')).toBe('other');
    expect(detectFileCategory('video', 'consult.mp4', 'video/mp4')).toBe('other');
    expect(detectFileCategory('document', 'id-card.png', null)).toBe('other');
  });

  it('handles a missing filename or MIME without throwing', () => {
    expect(detectFileCategory('image', null, null)).toBe('other');
    expect(detectFileCategory('image', undefined, undefined)).toBe('other');
    expect(detectFileCategory('image', '', '')).toBe('other');
  });

  it('applies a stable precedence: panorama > cbct > dicom > report', () => {
    // A panorama exported as DICOM is still a panorama study for the clinician.
    expect(detectFileCategory('medical_image', 'panorama.dcm', 'application/dicom')).toBe('panorama');
    // A CBCT export is CBCT, not generic DICOM.
    expect(detectFileCategory('medical_image', 'cbct_fov.dcm', 'application/dicom')).toBe('cbct');
    // DICOM wins over the report rule when no report hint exists.
    expect(detectFileCategory('medical_image', 'scan.dcm', 'application/dicom')).toBe('dicom');
  });

  it('is case-insensitive on filename and MIME', () => {
    expect(detectFileCategory('IMAGE', 'CBCT_UPPER.DCM', 'APPLICATION/DICOM')).toBe('cbct');
    expect(detectFileCategory('PDF', 'REPORT.PDF', 'APPLICATION/PDF')).toBe('report');
  });
});

describe('upload selection helpers', () => {
  it('derives a filename-safe MIME for unknown browser metadata', () => {
    expect(inferMimeFromFilename('panorama_2026.jpg')).toBe('image/jpeg');
    expect(inferMimeFromFilename('study.dcm')).toBe('application/dicom');
    expect(inferMimeFromFilename('report.pdf')).toBe('application/pdf');
  });

  it('maps each clinical category to a valid persisted medical file type', () => {
    expect(resolveUploadFileType('panorama', 'pano.jpg', 'image/jpeg')).toBe('image');
    expect(resolveUploadFileType('cbct', 'cbct_lower.dcm', 'application/dicom')).toBe('medical_image');
    expect(resolveUploadFileType('dicom', 'scan.dcm', 'application/dicom')).toBe('medical_image');
    expect(resolveUploadFileType('report', 'report.pdf', 'application/pdf')).toBe('pdf');
    expect(resolveUploadFileType('other', 'photo.png', 'image/png')).toBe('image');
  });
});

describe('panorama analysis capability', () => {
  const file = (
    filename: string,
    mime_type: string,
    medical_category: string | null = 'panorama',
    size_bytes = 1024,
  ) => ({
    original_filename: filename,
    mime_type,
    medical_category: medical_category as MedicalCategory | null,
    size_bytes,
  });

  it.each([
    ['image/jpeg', 'panorama.jpg'],
    ['image/jpeg', 'panorama.jpeg'],
    ['image/png', 'panorama.png'],
    ['image/webp', 'panorama.webp'],
  ])('allows %s (%s) within the server limit', (mime, filename) => {
    expect(isAnalyzablePanoramaFile(file(filename, mime))).toBe(true);
  });

  it('uses the filename only when the stored MIME is generic', () => {
    expect(isAnalyzablePanoramaFile(file('panorama.jpg', 'application/octet-stream'))).toBe(true);
    expect(isAnalyzablePanoramaFile(file('study.dcm', 'application/dicom'))).toBe(false);
    expect(isAnalyzablePanoramaFile(file('panorama.dcm', 'image/jpeg'))).toBe(false);
  });

  it('does not enable analysis for PDFs, CBCT/DICOM categories, or oversized images', () => {
    expect(isAnalyzablePanoramaFile(file('study.pdf', 'application/pdf'))).toBe(false);
    expect(isAnalyzablePanoramaFile(file('cbct.png', 'image/png', 'cbct'))).toBe(false);
    expect(isAnalyzablePanoramaFile(file('panorama.png', 'image/png', 'panorama', 20 * 1024 * 1024 + 1))).toBe(false);
  });

  it('offers separate imaging-center actions through the single patient panorama viewer', () => {
    const patientFiles = readFileSync(
      resolve(__dirname, '../../components/dashboard/patients/PatientMedicalFilesTab.tsx'),
      'utf8',
    );
    const patientPage = readFileSync(
      resolve(__dirname, '../../app/(dashboard)/dashboard/[clinicSlug]/patients/[patientId]/page.tsx'),
      'utf8',
    );
    const viewer = readFileSync(
      resolve(__dirname, '../../components/dashboard/patients/PanoramaViewer.tsx'),
      'utf8',
    );
    const analyzer = readFileSync(
      resolve(__dirname, '../../components/features/AiXrayAnalyzer.tsx'),
      'utf8',
    );

    expect(patientFiles).toContain("variant === 'imaging' && (");
    expect(patientFiles).toContain("onOpenPanorama(file, variant === 'imaging' ? 'view' : 'analysis')");
    expect(patientFiles).toContain("onClick={() => onOpenPanorama(file, variant === 'imaging' ? 'view' : 'analysis')}");
    expect(patientFiles).toContain("onOpenPanorama(file, 'analysis')");
    expect(patientFiles).toContain("t('patientFiles.analyzePanorama')");
    expect(patientPage.match(/<PanoramaViewer\b/g)).toHaveLength(1);
    expect(patientPage).toContain("onOpenPanorama={(file, mode) => openPanorama(file, 'studies', mode)}");
    expect(patientPage).toContain('mode={panoramaMode}');
    expect(viewer.match(/<AiXrayAnalyzer\b/g)).toHaveLength(1);
    expect(viewer).toContain('viewOnly={mode === \'view\'}');
    expect(viewer).toContain('manualStart = true');
    expect(viewer).toContain('medicalFileId={medicalFileId}');
    expect(viewer).toContain('}, [clinicId, medicalFileId]);');
    expect(analyzer).toMatch(/!autoAnalyzeOnConsent \|\|\s+manualStart \|\|\s+viewOnly \|\|/);
  });
});

describe('category ↔ server contract', () => {
  it('buckets every persisted MedicalFileType into a real category', () => {
    const valid = new Set<MedicalCategory>(Object.keys(CATEGORY_METAS) as MedicalCategory[]);
    expect(PERSISTED_FILE_TYPES.length).toBeGreaterThan(0);
    for (const fileType of PERSISTED_FILE_TYPES) {
      const category = detectFileCategory(fileType, null, null);
      expect(valid.has(category), `${fileType} → ${category}`).toBe(true);
      expect(category).not.toBe('all'); // `all` is a filter, never a bucket
    }
  });

  it('exposes a colour-coded meta entry for every filter key, including `all`', () => {
    const required: MedicalCategory[] = ['all', 'panorama', 'cbct', 'dicom', 'report', 'other'];
    expect(Object.keys(CATEGORY_METAS).sort()).toEqual([...required].sort());
    for (const key of required) {
      const meta = CATEGORY_METAS[key];
      expect(meta.label.length, `${key} needs an arabic label`).toBeGreaterThan(0);
      expect(meta.border).toMatch(/^border-/);
      expect(meta.bgBadge.length).toBeGreaterThan(0);
      expect(meta.textBadge.length).toBeGreaterThan(0);
      expect(meta.iconBg.length).toBeGreaterThan(0);
      expect(meta.glow.length).toBeGreaterThan(0);
    }
  });

  it('keeps distinct colours per clinical category (no duplicate badges)', () => {
    const buckets: MedicalCategory[] = ['panorama', 'cbct', 'dicom', 'report', 'other'];
    const badges = buckets.map((b) => CATEGORY_METAS[b].bgBadge);
    expect(new Set(badges).size).toBe(badges.length);
  });
});

describe('upload ceilings mirror the server-side validation', () => {
  it('advertises a 2 GiB direct-upload ceiling for DICOM medical images', () => {
    expect(getMedicalSizeLimit('medical_image')).toBe(2 * 1024 * 1024 * 1024);
  });

  it('keeps medical images the largest accepted class (study-grade uploads)', () => {
    const limits = getAllMedicalSizeLimits();
    for (const [type, limit] of Object.entries(limits)) {
      if (type === 'medical_image') continue;
      expect(limits.medical_image).toBeGreaterThan(limit);
    }
  });
});

describe('medical image preview and upload safety', () => {
  const projectRoot = resolve(__dirname, '../..');
  const readSource = (relativePath: string) =>
    readFileSync(resolve(projectRoot, relativePath), 'utf8');

  it('keeps one patient-page viewer and a single image element across both file tabs', () => {
    const patientPage = readSource('app/(dashboard)/dashboard/[clinicSlug]/patients/[patientId]/page.tsx');
    const patientFiles = readSource('components/dashboard/patients/PatientMedicalFilesTab.tsx');
    const viewer = readSource('components/dashboard/patients/PanoramaViewer.tsx');
    const financialFiles = readSource('components/dashboard/patients/PatientFinancialFilesPanel.tsx');
    const analyzer = readSource('components/features/AiXrayAnalyzer.tsx');

    expect(patientFiles).not.toContain('optimizeImageForUpload');
    expect(financialFiles).not.toContain('optimizeImageForUpload');
    expect(patientFiles).not.toContain('PanoramaViewer');
    expect(patientPage.match(/<PanoramaViewer\b/g)).toHaveLength(1);
    expect(patientPage).toContain("onOpenPanorama={(file, mode) => openPanorama(file, 'files', mode)}");
    expect(patientPage).toContain("onOpenPanorama={(file, mode) => openPanorama(file, 'studies', mode)}");
    expect(patientPage.indexOf('<PanoramaViewer')).toBeLessThan(
      patientPage.indexOf('<div className="min-h-[40vh]">'),
    );
    expect(patientPage).toContain('visible={panoramaViewerOpen && panoramaSourceTab === effectiveTab}');
    expect(viewer).toContain('loadedFileKeyRef.current === fileKey');
    expect(viewer).toContain('imageUrlFileKeyRef.current === fileKey');
    expect(viewer).not.toContain('fixed inset-0');
    expect(analyzer.match(/<img\b/g)).toHaveLength(1);
  });

  it('opens the complete analysis station in one view and preserves visited sessions panels', () => {
    const patientPage = readSource('app/(dashboard)/dashboard/[clinicSlug]/patients/[patientId]/page.tsx');
    const viewer = readSource('components/dashboard/patients/PanoramaViewer.tsx');
    const analyzer = readSource('components/features/AiXrayAnalyzer.tsx');

    expect(patientPage).toContain('عرض الأشعة');
    expect(patientPage).toContain('sessionsTabVisited');
    expect(patientPage).toContain("hidden={effectiveTab !== 'sessions'}");
    expect(viewer).toContain('autoAnalyzeOnConsent');
    expect(viewer).toContain('manualStart={manualStart}');
    expect(viewer).not.toContain('analysisOpen');
    expect(viewer).not.toContain('max-w-5xl');
    expect(analyzer).toContain('analysisHistoryFileId');
    expect(analyzer).toContain('autoAnalysisFileRef.current === medicalFileId');
    expect(patientPage).toContain('manualStart');
    expect(patientPage).toContain("onAnalyzeRequest={() => setPanoramaMode('analysis')}");
    expect(viewer).toContain('onAnalyzeRequest={onAnalyzeRequest}');
    expect(analyzer).toContain('xl:grid-cols-[minmax(16rem,24%)_minmax(0,52%)_minmax(16rem,24%)]');
    expect(analyzer).toContain('تحليل صورة الأشعة');
    expect(analyzer).toContain('manualStart ||');
    expect(analyzer).toContain('<option value={0.4}>سريع 40%</option>');
    expect(analyzer).toContain('<option value={0.25}>متوازن 25%</option>');
    expect(analyzer).toContain('<option value={0.15}>دقيق 15%</option>');
    expect(analyzer.indexOf('aria-label="إعدادات تحليل الأشعة"')).toBeLessThan(
      analyzer.indexOf('aria-label="عارض صورة الأشعة"'),
    );
    expect(analyzer.indexOf('aria-label="عارض صورة الأشعة"')).toBeLessThan(
      analyzer.indexOf('aria-label="نتائج تحليل الأشعة"'),
    );
    expect(analyzer.indexOf('aria-label="أدوات محطة تحليل الأشعة"')).toBeLessThan(
      analyzer.indexOf('<div ref={viewportRef}'),
    );
    expect(analyzer).toContain('تحريك صورة الأشعة');
    expect(analyzer).toContain('className="order-1 min-w-0 space-y-3 xl:order-2"');
    expect(analyzer).toContain('className="order-2 min-w-0 rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-lg flex flex-col xl:order-1"');
    expect(analyzer).toContain('className="order-3 min-w-0 rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-lg flex flex-col xl:order-3"');
    expect(analyzer).toContain('لا توجد نتيجة محفوظة. يلزم تأكيد موافقة المريض قبل بدء تحليل الأشعة.');
    expect(analyzer).not.toContain('تحليل بالذكاء الاصطناعي');
  });

  it('uses an authenticated transformed preview only after the user clicks preview', () => {
    const previewButton = readSource('components/dashboard/clinic/SignedImagePreviewButton.tsx');
    const fileRoute = readSource('app/api/clinic/medical-files/[fileId]/route.ts');

    expect(previewButton).toContain("variant: 'preview'");
    expect(previewButton).toContain('onClick={(e) => void open');
    expect(fileRoute).toContain("variant === 'preview'");
    expect(fileRoute).toContain('width: 1200, height: 900');
    expect(fileRoute).toContain("'Cache-Control': 'private, no-store'");
  });
});
