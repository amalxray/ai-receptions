import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { treatmentSessionDraftSchema } from '@/lib/patients/clinicalSessions';

const baseProcedure = {
  service_name_snapshot: 'Clinical exam',
  description: 'Documented procedure',
  tooth_assignment: { system: 'FDI', scope: 'teeth', tooth_numbers: [11] },
  execution_status: 'not_performed',
};
const baseSession = {
  provider_id: '11111111-1111-4111-8111-111111111111',
  occurred_at: '2026-12-29T10:00:00.000Z',
  procedures: [baseProcedure],
};

describe('clinical session draft flow', () => {
  it('requires provider, visit time and one described procedure; clinical narrative stays optional', () => {
    const parsed = treatmentSessionDraftSchema.safeParse(baseSession);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.complaint).toBe('');
      expect(parsed.data.examination).toBe('');
      expect(parsed.data.diagnosis).toBe('');
      expect(parsed.data.procedures).toHaveLength(1);
    }
    expect(treatmentSessionDraftSchema.safeParse({ ...baseSession, provider_id: undefined }).success).toBe(false);
    expect(treatmentSessionDraftSchema.safeParse({ ...baseSession, occurred_at: undefined }).success).toBe(false);
    expect(treatmentSessionDraftSchema.safeParse({ ...baseSession, procedures: [] }).success).toBe(false);
    expect(treatmentSessionDraftSchema.safeParse({ ...baseSession, procedures: [{ ...baseProcedure, description: '' }] }).success).toBe(false);
  });

  it('accepts a linked approved plan item only with the full link triple and matching FDI results', () => {
    const link = {
      plan_id: '22222222-2222-4222-8222-222222222222',
      plan_version_id: '33333333-3333-4333-8333-333333333333',
      plan_item_id: '44444444-4444-4444-8444-444444444444',
    };
    expect(treatmentSessionDraftSchema.safeParse({ ...baseSession, procedures: [{ ...baseProcedure, ...link }] }).success).toBe(true);
    expect(treatmentSessionDraftSchema.safeParse({ ...baseSession, procedures: [{ ...baseProcedure, plan_item_id: link.plan_item_id }] }).success).toBe(false);
    expect(treatmentSessionDraftSchema.safeParse({
      ...baseSession,
      procedures: [{ ...baseProcedure, execution_status: 'partial', tooth_executions: [] }],
    }).success).toBe(false);
  });

  it('keeps selected plan actions separate until added and retains draft inputs when save fails', () => {
    const panel = readFileSync(resolve(process.cwd(), 'components/dashboard/patients/PatientClinicalSessionsPanel.tsx'), 'utf8');
    expect(panel).toContain('procedures: procedures.map');
    expect(panel).toContain('setProcedures((current) => [...current, { ...procedure');
    expect(panel).toContain('إضافة الإجراء إلى الجلسة');
    expect(panel).toContain('provider_id=${encodeURIComponent(providerId)}');
    expect(panel).toContain('setError(cause instanceof Error ? cause.message');
    expect(panel).toContain('TREATMENT_PLAN_VERSION_NOT_APPROVED');
    expect(panel).toContain('await load()');
  });

  it('presents the clinical session in workflow order and keeps draft save separate from approval', () => {
    const panel = readFileSync(resolve(process.cwd(), 'components/dashboard/patients/PatientClinicalSessionsPanel.tsx'), 'utf8');
    const sections = [
      'الطبيب المسؤول وتاريخ الجلسة',
      '1. معلومات الزيارة والشكوى',
      '2. الفحص والتشخيص',
      '3. ماذا فعل الطبيب خلال الجلسة؟',
      '4. المتابعة (اختياري)',
    ].map((heading) => panel.indexOf(heading));

    expect(sections.every((index) => index >= 0)).toBe(true);
    expect(sections).toEqual([...sections].sort((a, b) => a - b));
    expect(panel).toContain('onClick={() => void saveDraft()}');
    expect(panel).toContain('onClick={() => void finalize(editingId || correctionTarget)}');
    expect(panel).toContain('إجراء منفصل للمسودة المحفوظة');
    expect(panel).toContain('grid gap-3 sm:grid-cols-2');
    expect(panel).toContain('<details className="mt-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">');
  });

  it('links plan item to session procedure with FDI tooth, stage, service_id, and plan ids', () => {
    const panel = readFileSync(resolve(process.cwd(), 'components/dashboard/patients/PatientClinicalSessionsPanel.tsx'), 'utf8');
    // PlanItem type includes service_id
    expect(panel).toContain('service_id: string | null');
    // selectProcedurePlanItem sets all required fields from plan item
    expect(panel).toContain('planId: plan?.id ?? \'\'');
    expect(panel).toContain('versionId: version?.id ?? \'\'');
    expect(panel).toContain('itemId: item.id');
    expect(panel).toContain('serviceId: item.service_id ?? \'\'');
    expect(panel).toContain('assignment: item.tooth_assignment');
    expect(panel).toContain('stageNumber: item.stage_number');
    // Payload passes plan ids, service_id, tooth_assignment, stage_number to session
    expect(panel).toContain('plan_id: item.planId || null');
    expect(panel).toContain('plan_version_id: item.versionId || null');
    expect(panel).toContain('plan_item_id: item.itemId || null');
    expect(panel).toContain('service_id: item.serviceId || null');
    expect(panel).toContain('tooth_assignment: item.assignment');
    expect(panel).toContain('stageNumber: stageNumberForProcedure(item.plan_item_id)');
    expect(panel).toContain('stageNumber: item.stage_number');
    // Tooth not re-selectable when linked to plan (readOnly chart)
    expect(panel).toContain('readOnly={Boolean(procedure.itemId)}');
    // Dropdown shows tooth number and stage for clarity
    expect(panel).toContain('assignmentLabel(item.tooth_assignment)');
    expect(panel).toContain('مرحلة {item.stage_number}');
    // Clear distinction: custom procedure vs plan-linked
    expect(panel).toContain('علاج غير موجود في الخطة (بدون خطة)');
  });

  it('previews the same patient files on demand without duplicate attachments and adapts to narrow screens', () => {
    const panel = readFileSync(resolve(process.cwd(), 'components/dashboard/patients/PatientClinicalSessionsPanel.tsx'), 'utf8');
    const sql = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261228000200_patient_clinical_sessions.sql'), 'utf8');
    expect(panel).toContain('sessionAttachedFileIds');
    expect(panel).toContain('<SignedImagePreviewButton');
    expect(panel).toContain('<PatientPdfPreviewButton');
    expect(panel).toContain('grid gap-2 sm:grid-cols-2');
    expect(panel).toContain('flex flex-wrap gap-2');
    expect(panel).toContain('onClick={() => void saveDraft()}');
    expect(panel).toContain('onClick={() => void finalize(editingId || correctionTarget)}');
    expect(sql).toContain("s.status='finalized'");
  });
});
