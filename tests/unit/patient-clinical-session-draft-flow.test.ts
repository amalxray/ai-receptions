import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  hasDuplicatePlannedProcedureSelection,
  summarizePlanItemToothProgress,
  treatmentSessionDraftSchema,
} from '@/lib/patients/clinicalSessions';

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
  it('blocks a duplicate plan item on overlapping teeth within one session only', () => {
    const assignment = { system: 'FDI' as const, scope: 'teeth' as const, tooth_numbers: [11, 12] };
    const sameItem = { plan_item_id: 'plan-item-1', tooth_assignment: assignment };

    expect(hasDuplicatePlannedProcedureSelection([sameItem], sameItem)).toBe(true);
    expect(hasDuplicatePlannedProcedureSelection(
      [sameItem],
      { plan_item_id: 'plan-item-2', tooth_assignment: assignment },
    )).toBe(false);
    expect(hasDuplicatePlannedProcedureSelection(
      [sameItem],
      { plan_item_id: 'plan-item-1', tooth_assignment: { ...assignment, tooth_numbers: [13] } },
    )).toBe(false);
    expect(hasDuplicatePlannedProcedureSelection(
      [sameItem],
      { plan_item_id: 'plan-item-1', tooth_assignment: { ...assignment, tooth_numbers: [12, 13] } },
    )).toBe(true);
    expect(hasDuplicatePlannedProcedureSelection(
      [{ plan_item_id: 'plan-item-3', tooth_assignment: { system: 'FDI', scope: 'full_mouth', tooth_numbers: [] } }],
      { plan_item_id: 'plan-item-3', tooth_assignment: { system: 'FDI', scope: 'full_mouth', tooth_numbers: [] } },
    )).toBe(true);
    expect(hasDuplicatePlannedProcedureSelection(
      [{ plan_item_id: 'plan-item-3', tooth_assignment: { system: 'FDI', scope: 'full_mouth', tooth_numbers: [] } }],
      { plan_item_id: 'plan-item-3', tooth_assignment: assignment },
    )).toBe(true);
    expect(hasDuplicatePlannedProcedureSelection(
      [sameItem],
      { plan_item_id: 'plan-item-2', tooth_assignment: assignment },
    )).toBe(false);
  });

  it('aggregates finalized tooth execution and leaves draft or superseded records out', () => {
    const summary = summarizePlanItemToothProgress([
      { status: 'draft', procedures: [{ plan_item_id: 'item', tooth_executions: [{ tooth_number: 11, execution_status: 'completed' }] }] },
      { status: 'superseded', procedures: [{ plan_item_id: 'item', tooth_executions: [{ tooth_number: 12, execution_status: 'completed' }] }] },
      { status: 'finalized', procedures: [{ plan_item_id: 'item', tooth_executions: [
        { tooth_number: 11, execution_status: 'partial' },
        { tooth_number: 12, execution_status: 'completed' },
      ] }] },
      { status: 'finalized', procedures: [{ plan_item_id: 'item', tooth_executions: [{ tooth_number: 11, execution_status: 'completed' }] }] },
      { status: 'finalized', procedures: [{ plan_item_id: 'item', tooth_executions: [{ tooth_number: 14, execution_status: 'partial' }] }] },
    ], 'item', [11, 12, 13, 14]);

    expect(summary).toEqual({ completed: [11, 12], started: [14], remaining: [13] });
  });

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

  it('rejects duplicate linked item teeth in an API draft while allowing another item on the same tooth', () => {
    const link = {
      plan_id: '22222222-2222-4222-8222-222222222222',
      plan_version_id: '33333333-3333-4333-8333-333333333333',
      plan_item_id: '44444444-4444-4444-8444-444444444444',
    };
    const linkedProcedure = { ...baseProcedure, ...link };
    const duplicate = treatmentSessionDraftSchema.safeParse({
      ...baseSession,
      procedures: [linkedProcedure, { ...linkedProcedure }],
    });
    expect(duplicate.success).toBe(false);
    if (!duplicate.success) {
      expect(duplicate.error.issues.some((issue) => issue.message === 'PLAN_ITEM_TOOTH_DUPLICATED_IN_SESSION')).toBe(true);
    }

    const overlappingRange = treatmentSessionDraftSchema.safeParse({
      ...baseSession,
      procedures: [
        { ...linkedProcedure, tooth_assignment: { system: 'FDI', scope: 'teeth', tooth_numbers: [11, 12] } },
        { ...linkedProcedure, tooth_assignment: { system: 'FDI', scope: 'teeth', tooth_numbers: [12, 13] } },
      ],
    });
    expect(overlappingRange.success).toBe(false);

    const wholeMouthAndTooth = treatmentSessionDraftSchema.safeParse({
      ...baseSession,
      procedures: [
        { ...linkedProcedure, tooth_assignment: { system: 'FDI', scope: 'full_mouth', tooth_numbers: [] } },
        linkedProcedure,
      ],
    });
    expect(wholeMouthAndTooth.success).toBe(false);

    const differentPlanItem = treatmentSessionDraftSchema.safeParse({
      ...baseSession,
      procedures: [
        linkedProcedure,
        { ...linkedProcedure, plan_item_id: '55555555-5555-4555-8555-555555555555' },
      ],
    });
    expect(differentPlanItem.success).toBe(true);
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
    expect(panel).toContain('hasDuplicatePlannedProcedureSelection');
    expect(panel).toContain('PATIENT_NOT_FOUND:');
    expect(panel).toContain('PATIENT_SCOPE_LOOKUP_FAILED:');
    expect(panel).toContain('CLINICAL_RECORDS_NOT_AVAILABLE_FOR_NON_CLINIC:');
    expect(panel).toContain('TREATMENT_SESSION_READ_FAILED:');
  });

  it('uses concise result choices and does not present a partial procedure as quantity zero', () => {
    const panel = readFileSync(resolve(process.cwd(), 'components/dashboard/patients/PatientClinicalSessionsPanel.tsx'), 'utf8');
    expect(panel).toContain('اكتمل العلاج');
    expect(panel).toContain('تم جزء من العلاج');
    expect(panel).toContain('لم يبدأ التنفيذ');
    expect(panel).not.toContain('كمية التنفيذ (اختياري)');
    expect(panel).toContain("quantity: status === 'completed' ? current.quantity : ''");
    expect(panel).toContain('Number(item.performed_quantity || 0) > 0');
  });

  it('presents the clinical session in workflow order and keeps draft save separate from approval', () => {
    const panel = readFileSync(resolve(process.cwd(), 'components/dashboard/patients/PatientClinicalSessionsPanel.tsx'), 'utf8');
    const sections = [
      '1. اختر السن أو الأسنان',
      '2. تشخيص الحالة',
      'الطبيب المسؤول وتاريخ الجلسة',
      'تفاصيل الزيارة والفحص (اختياري)',
      '3. الإجراء المنفذ',
      'المتابعة (اختياري)',
    ].map((heading) => panel.indexOf(heading));

    expect(sections.every((index) => index >= 0)).toBe(true);
    expect(sections).toEqual([...sections].sort((a, b) => a - b));
    expect(panel).toContain('onClick={() => void saveDraft()}');
    expect(panel).toContain('onClick={() => void finalize(editingId || correctionTarget)}');
    expect(panel).toContain('إجراء منفصل للمسودة المحفوظة');
    expect(panel).toContain('grid gap-3 sm:grid-cols-2');
    expect(panel).toContain('<details className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">');
    const procedureDetailsStart = panel.indexOf('<details className="mt-3 rounded-xl border border-slate-200 bg-white p-3">');
    const procedureDetails = panel.slice(procedureDetailsStart, panel.indexOf('</details>', procedureDetailsStart));
    expect(procedureDetails).toContain('تشخيص الإجراء (اختياري إذا اختلف عن تشخيص الحالة)');
    expect(panel).toContain('diagnosis_snapshot: item.diagnosis');
    expect(panel).toContain('diagnosis,');
    expect(panel).not.toContain('الخطة والأسنان المرتبط بها');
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
