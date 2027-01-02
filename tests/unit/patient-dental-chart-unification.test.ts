import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inferDentitionFromFdiAssignment } from '@/components/dashboard/patients/FdiToothPlanChart';
import { isImagingFile, patientFileTabs } from '@/lib/services/imagingPatientFile';

describe('patient dental chart unification', () => {
  it('infers permanent and primary dentition from FDI numbers', () => {
    expect(inferDentitionFromFdiAssignment({ system: 'FDI', scope: 'teeth', tooth_numbers: [36] })).toBe('permanent');
    expect(inferDentitionFromFdiAssignment({ system: 'FDI', scope: 'teeth', tooth_numbers: [54] })).toBe('primary');
  });

  it('keeps one shared chart surface and separates plan/session contexts', () => {
    const plan = readFileSync(resolve(process.cwd(), 'components/dashboard/patients/PatientTreatmentPlansPanel.tsx'), 'utf8');
    const session = readFileSync(resolve(process.cwd(), 'components/dashboard/patients/PatientClinicalSessionsPanel.tsx'), 'utf8');
    const page = readFileSync(resolve(process.cwd(), 'app/(dashboard)/dashboard/[clinicSlug]/patients/[patientId]/page.tsx'), 'utf8');

    expect(plan).toContain("chartContext === 'plan'");
    expect(session).toContain("chartContext === 'session'");
    expect(session).toContain('readOnly={Boolean(procedure.itemId)}');
    expect(page).toContain("useState<'plan' | 'session'>('plan')");
    expect(page).toContain('chartContext={dentalChartContext}');
    expect(plan).not.toContain('lg:grid-cols-[minmax(390px');
    expect(plan).toContain('min-w-0 space-y-4');
    expect(session).toContain('className="space-y-4"');
    expect(session).not.toContain('xl:grid-cols-[minmax(260px,0.42fr)_minmax(480px,1.58fr)]');
    expect(page).toContain('الأشعة والصور');
    expect(page).toContain('setPanoramaViewerOpen(true)');
  });

  it('keeps clinical-session and x-ray card UI out of imaging-center-only patient files', () => {
    const page = readFileSync(resolve(process.cwd(), 'app/(dashboard)/dashboard/[clinicSlug]/patients/[patientId]/page.tsx'), 'utf8');
    const imagingTabKeys = patientFileTabs('imaging_center').map((tab) => tab.key);

    expect(isImagingFile('imaging_center')).toBe(true);
    expect(imagingTabKeys).not.toContain('sessions');
    expect(imagingTabKeys).toEqual(expect.arrayContaining(['requests', 'studies']));
    expect(patientFileTabs('clinic').map((tab) => tab.key)).toContain('sessions');
    expect(page).toContain('{!imagingMode && sessionsTabVisited && (');
    expect(page).toContain('setPanoramaViewerOpen(true)');
    expect(page).toContain('الأشعة والصور');
    expect(page).toContain("{effectiveTab === 'requests' && clinicId && (");
    expect(page).toContain('<PatientImagingRequestsPanel');
    expect(page).toContain('<PatientMedicalFilesTab');
    expect(page).toContain('variant="imaging"');
    expect(page).toContain("onOpenPanorama={(file, mode) => openPanorama(file, 'studies', mode)}");
    expect(page).toContain('<PanoramaViewer');
  });

  it('keeps legacy metadata sessions read-only', () => {
    const legacyPanel = readFileSync(resolve(process.cwd(), 'components/dashboard/patients/PatientSessionsPanel.tsx'), 'utf8');
    const page = readFileSync(resolve(process.cwd(), 'app/(dashboard)/dashboard/[clinicSlug]/patients/[patientId]/page.tsx'), 'utf8');
    expect(legacyPanel).toContain('readOnly?: boolean');
    expect(legacyPanel).toContain('{open && !readOnly');
    expect(page).toContain('sessions={sessions}');
    expect(page).toContain('readOnly');
  });

  it('rejects legacy metadata sessions writes at the patient API boundary', () => {
    const route = readFileSync(resolve(process.cwd(), 'app/api/patients/[patientId]/route.ts'), 'utf8');
    expect(route).toContain("Object.prototype.hasOwnProperty.call(body.metadata, 'sessions')");
    expect(route).toContain('LEGACY_PATIENT_SESSIONS_READ_ONLY');
  });

  it('rederives linked procedure stage from the approved plan item when reopening a draft', () => {
    const sessionPanel = readFileSync(resolve(process.cwd(), 'components/dashboard/patients/PatientClinicalSessionsPanel.tsx'), 'utf8');
    expect(sessionPanel).toContain('stageNumberForProcedure(item.plan_item_id)');
    expect(sessionPanel).toContain('stageNumber: item.stage_number');
  });
});
