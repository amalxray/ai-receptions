import { describe, expect, it } from 'vitest';
import {
  appendTreatmentPlanItem,
  areDuplicateTreatmentPlanItems,
  calculateTreatmentPlanCost,
  fdiToothAssignmentSchema,
  isValidFdiToothNumber,
  priceTreatmentPlanItems,
  treatmentPlanItemInputSchema,
} from '@/lib/patients/treatmentPlans';

describe('FDI treatment plan contracts', () => {
  it('prevents the same procedure from being added twice to the same teeth and stage without blocking valid procedures', () => {
    const base = {
      service_id: 'svc-1',
      service_name: 'Restoration',
      description: 'Composite filling',
      stage_number: 1,
      tooth_assignment: { system: 'FDI' as const, scope: 'teeth' as const, tooth_numbers: [16] },
    };

    const first = appendTreatmentPlanItem([], base);
    expect(first).toEqual({ ok: true, items: [base] });
    if (!first.ok) throw new Error('Expected first procedure to be accepted');

    const anotherProcedure = appendTreatmentPlanItem(first.items, { ...base, service_id: 'svc-2', service_name: 'Root canal' });
    expect(anotherProcedure.ok).toBe(true);
    if (!anotherProcedure.ok) throw new Error('Expected a different procedure on the same tooth to be accepted');

    expect(appendTreatmentPlanItem(anotherProcedure.items, base)).toEqual({ ok: false, reason: 'duplicate' });
    expect(areDuplicateTreatmentPlanItems(base, { ...base, tooth_assignment: { ...base.tooth_assignment, tooth_numbers: [17] } })).toBe(false);
    expect(areDuplicateTreatmentPlanItems(base, { ...base, stage_number: 2 })).toBe(false);
  });

  it('matches manually named procedures and treats full-mouth assignment as overlapping selected teeth', () => {
    const manual = {
      service_id: null,
      service_name: 'إجراء يدوي',
      description: 'حشوة',
      stage_number: 1,
      tooth_assignment: { system: 'FDI' as const, scope: 'full_mouth' as const, tooth_numbers: [] as [] },
    };
    expect(areDuplicateTreatmentPlanItems(manual, {
      ...manual,
      service_name: ' إجراء يدوي ',
      tooth_assignment: { system: 'FDI', scope: 'teeth', tooth_numbers: [16] },
    })).toBe(true);
    expect(areDuplicateTreatmentPlanItems(manual, { ...manual, description: 'تنظيف' })).toBe(false);
  });

  it('accepts every permanent and primary FDI position and rejects invalid positions', () => {
    for (const quadrant of [1, 2, 3, 4]) {
      for (let position = 1; position <= 8; position += 1) expect(isValidFdiToothNumber(quadrant * 10 + position)).toBe(true);
    }
    for (const quadrant of [5, 6, 7, 8]) {
      for (let position = 1; position <= 5; position += 1) expect(isValidFdiToothNumber(quadrant * 10 + position)).toBe(true);
    }
    for (const invalid of [10, 19, 20, 29, 30, 39, 40, 49, 50, 56, 60, 66, 70, 76, 80, 86, 91]) {
      expect(isValidFdiToothNumber(invalid)).toBe(false);
    }
  });

  it('requires unique FDI teeth and distinguishes whole-mouth assignment', () => {
    expect(fdiToothAssignmentSchema.safeParse({ system: 'FDI', scope: 'teeth', tooth_numbers: [11, 21, 64] }).success).toBe(true);
    expect(fdiToothAssignmentSchema.safeParse({ system: 'FDI', scope: 'teeth', tooth_numbers: [11, 11] }).success).toBe(false);
    expect(fdiToothAssignmentSchema.safeParse({ system: 'FDI', scope: 'full_mouth', tooth_numbers: [] }).success).toBe(true);
    expect(fdiToothAssignmentSchema.safeParse({ system: 'FDI', scope: 'full_mouth', tooth_numbers: [11] }).success).toBe(false);
  });

  it('prices services from the clinic catalog and snapshots rounded costs in the clinic currency', () => {
    const items = priceTreatmentPlanItems([{
      service_id: 'svc-1', service_name: 'ignored client label', description: 'restoration', stage_number: 1,
      quantity: 2, unit_price_override: null, tooth_assignment: { system: 'FDI', scope: 'teeth', tooth_numbers: [26, 27] },
    }], [{ id: 'svc-1', name: 'Restoration', price: 125.25, pricing_type: 'fixed', active: true }], 'jod', false);
    expect(items[0].service_name).toBe('Restoration');
    expect(items[0].line_subtotal).toBe(250.5);
    expect(calculateTreatmentPlanCost(items, 10.25, 4, 'JOD')).toEqual({ currency: 'JOD', subtotal: 250.5, discount_amount: 10.25, tax_amount: 4, total: 244.25 });
  });

  it('requires estimate authority for a manual price and blocks a discount over subtotal', () => {
    const input = [{ service_id: 'svc-1', service_name: 'Service', description: '', stage_number: 1, quantity: 1, unit_price_override: 100, tooth_assignment: { system: 'FDI' as const, scope: 'full_mouth' as const, tooth_numbers: [] as [] } }];
    expect(() => priceTreatmentPlanItems(input, [{ id: 'svc-1', name: 'Service', price: null, pricing_type: 'case_by_case', active: true }], 'ILS', false)).toThrow('TREATMENT_ESTIMATE_PERMISSION_REQUIRED');
    const priced = priceTreatmentPlanItems(input, [{ id: 'svc-1', name: 'Service', price: null, pricing_type: 'case_by_case', active: true }], 'ILS', true);
    expect(() => calculateTreatmentPlanCost(priced, 100.01, 0, 'ILS')).toThrow('DISCOUNT_EXCEEDS_SUBTOTAL');
  });

  it('normalizes quantity to the persisted two-decimal scale before calculating a snapshot', () => {
    const [priced] = priceTreatmentPlanItems([{
      service_id: 'svc-1', service_name: 'Service', description: '', stage_number: 1, quantity: 0.335,
      unit_price_override: null, tooth_assignment: { system: 'FDI', scope: 'full_mouth', tooth_numbers: [] },
    }], [{ id: 'svc-1', name: 'Service', price: 100, pricing_type: 'fixed', active: true }], 'ILS', false);
    expect(priced.quantity).toBe(0.34);
    expect(priced.line_subtotal).toBe(34);
  });

  it('allows a manual procedure only with a name, description, and explicit estimate', () => {
    const base = {
      service_id: null,
      service_name: 'إجراء يدوي',
      stage_number: 1,
      quantity: 1,
      tooth_assignment: { system: 'FDI' as const, scope: 'full_mouth' as const, tooth_numbers: [] as [] },
    };
    expect(treatmentPlanItemInputSchema.safeParse({ ...base, description: '', unit_price_override: 75 }).success).toBe(false);
    expect(treatmentPlanItemInputSchema.safeParse({ ...base, description: 'إجراء موصوف', unit_price_override: null }).success).toBe(false);
    expect(treatmentPlanItemInputSchema.safeParse({ ...base, description: 'إجراء موصوف', unit_price_override: 75 }).success).toBe(true);
  });

  it('rejects a service id absent from the clinic catalog and a soft-deleted service', () => {
    const item = {
      service_id: 'service-from-another-clinic', service_name: 'Service', description: 'Procedure', stage_number: 1,
      quantity: 1, unit_price_override: null, tooth_assignment: { system: 'FDI' as const, scope: 'full_mouth' as const, tooth_numbers: [] as [] },
    };
    expect(() => priceTreatmentPlanItems([item], [], 'ILS', false)).toThrow('PLAN_SERVICE_NOT_FOUND');
    expect(() => priceTreatmentPlanItems([{ ...item, service_id: 'deleted-service' }], [{ id: 'deleted-service', name: 'Service', price: 75, pricing_type: 'fixed', active: true, deleted_at: '2026-01-01T00:00:00Z' }], 'ILS', false)).toThrow('PLAN_SERVICE_INACTIVE');
  });
});
