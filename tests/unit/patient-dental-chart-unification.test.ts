import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inferDentitionFromFdiAssignment } from '@/components/dashboard/patients/FdiToothPlanChart';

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
