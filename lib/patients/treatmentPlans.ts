import { z } from 'zod';

export const PLAN_VERSION_STATUSES = [
  'draft',
  'pending_approval',
  'approved',
  'declined',
  'superseded',
] as const;
export type PlanVersionStatus = (typeof PLAN_VERSION_STATUSES)[number];

export const PLAN_ITEM_STATUSES = [
  'required',
  'in_progress',
  'completed',
  'deferred',
  'cancelled',
] as const;
export type PlanItemStatus = (typeof PLAN_ITEM_STATUSES)[number];

export const PLAN_APPROVAL_DECISIONS = ['approved', 'declined'] as const;
export type PlanApprovalDecision = (typeof PLAN_APPROVAL_DECISIONS)[number];

export const CONSENT_METHODS = ['electronic_signature', 'signed_document', 'verbal_recorded'] as const;
export type ConsentMethod = (typeof CONSENT_METHODS)[number];

export type FdiToothAssignment =
  | { system: 'FDI'; scope: 'teeth'; tooth_numbers: number[] }
  | { system: 'FDI'; scope: 'full_mouth'; tooth_numbers: [] };

export type TreatmentPlanDuplicateCandidate = {
  service_id?: string | null;
  service_name: string;
  description?: string | null;
  stage_number: number;
  tooth_assignment: FdiToothAssignment;
};

export function areDuplicateTreatmentPlanItems(
  left: TreatmentPlanDuplicateCandidate,
  right: TreatmentPlanDuplicateCandidate,
): boolean {
  if (left.stage_number !== right.stage_number) return false;

  const leftServiceId = left.service_id?.trim();
  const rightServiceId = right.service_id?.trim();
  const sameProcedure = leftServiceId || rightServiceId
    ? Boolean(leftServiceId && rightServiceId && leftServiceId === rightServiceId)
    : Boolean(
      left.service_name.trim()
      && left.service_name.trim().toLocaleLowerCase() === right.service_name.trim().toLocaleLowerCase()
      && (left.description ?? '').trim().toLocaleLowerCase() === (right.description ?? '').trim().toLocaleLowerCase(),
    );
  if (!sameProcedure) return false;

  const leftAssignment = left.tooth_assignment;
  const rightAssignment = right.tooth_assignment;
  if (leftAssignment.scope === 'full_mouth' || rightAssignment.scope === 'full_mouth') return true;
  return leftAssignment.tooth_numbers.some((number) => rightAssignment.tooth_numbers.includes(number));
}

export function appendTreatmentPlanItem<T extends TreatmentPlanDuplicateCandidate>(
  items: readonly T[],
  candidate: T,
): { ok: true; items: T[] } | { ok: false; reason: 'duplicate' } {
  if (items.some((item) => areDuplicateTreatmentPlanItems(item, candidate))) {
    return { ok: false, reason: 'duplicate' };
  }
  return { ok: true, items: [...items, candidate] };
}

export function isValidFdiToothNumber(value: number): boolean {
  if (!Number.isInteger(value)) return false;
  const quadrant = Math.floor(value / 10);
  const position = value % 10;
  if (quadrant >= 1 && quadrant <= 4) return position >= 1 && position <= 8;
  if (quadrant >= 5 && quadrant <= 8) return position >= 1 && position <= 5;
  return false;
}

export const fdiToothAssignmentSchema = z.discriminatedUnion('scope', [
  z.object({
    system: z.literal('FDI'),
    scope: z.literal('teeth'),
    tooth_numbers: z.array(z.number().int()).min(1).max(52),
  }),
  z.object({
    system: z.literal('FDI'),
    scope: z.literal('full_mouth'),
    tooth_numbers: z.array(z.never()).length(0),
  }),
]).superRefine((value, context) => {
  if (value.scope === 'teeth') {
    const seen = new Set<number>();
    value.tooth_numbers.forEach((number, index) => {
      if (!isValidFdiToothNumber(number)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['tooth_numbers', index],
          message: 'رقم السن غير صالح وفق FDI / ISO 3950.',
        });
      }
      if (seen.has(number)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['tooth_numbers', index],
          message: 'لا يجوز تكرار السن داخل الإجراء.',
        });
      }
      seen.add(number);
    });
  }
});

export const treatmentPlanItemInputSchema = z.object({
  item_key: z.string().uuid().optional(),
  service_id: z.string().uuid().nullable().optional(),
  service_name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).default(''),
  diagnosis: z.string().trim().max(2000).default(''),
  clinical_note: z.string().trim().max(4000).default(''),
  treatment_type: z.string().trim().max(80).nullable().optional(),
  stage_number: z.number().int().min(1).max(50).default(1),
  quantity: z.number().positive().max(10000).default(1),
  /** Required for custom/range pricing, validated against the clinic catalog and permissions server-side. */
  unit_price_override: z.number().finite().min(0).max(9_999_999_999.99).nullable().optional(),
  tooth_assignment: fdiToothAssignmentSchema,
}).superRefine((value, context) => {
  // A hand-entered procedure is still a priced plan line: do not accept an
  // unpriced text-only item or try to manufacture a clinic_services UUID.
  if (!value.service_id) {
    if (!value.description.trim()) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['description'], message: 'وصف الإجراء اليدوي مطلوب.' });
    }
    if (value.unit_price_override == null) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['unit_price_override'], message: 'التقدير المالي للإجراء اليدوي مطلوب.' });
    }
  }
});

export const treatmentPlanDraftInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  change_summary: z.string().trim().max(2000).default(''),
  discount_amount: z.number().finite().min(0).max(9_999_999_999.99).default(0),
  tax_amount: z.number().finite().min(0).max(9_999_999_999.99).default(0),
  items: z.array(treatmentPlanItemInputSchema).min(1).max(200),
});

export const treatmentPlanDecisionSchema = z.object({
  decision: z.enum(PLAN_APPROVAL_DECISIONS),
  consent_method: z.enum(CONSENT_METHODS),
  patient_name: z.string().trim().min(1).max(200),
  consent_document_file_id: z.string().uuid().nullable().optional(),
  signature_file_id: z.string().uuid().nullable().optional(),
  note: z.string().trim().max(2000).default(''),
}).superRefine((value, context) => {
  if (value.decision !== 'approved') return;
  if (value.consent_method === 'signed_document' && !value.consent_document_file_id) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['consent_document_file_id'], message: 'مستند الموافقة مطلوب لهذه الطريقة.' });
  }
  if (value.consent_method === 'electronic_signature' && !value.signature_file_id) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['signature_file_id'], message: 'ملف التوقيع الإلكتروني مطلوب لهذه الطريقة.' });
  }
});

export type TreatmentPlanItemInput = z.infer<typeof treatmentPlanItemInputSchema>;
export type TreatmentPlanDraftInput = z.infer<typeof treatmentPlanDraftInputSchema>;
export type TreatmentPlanDecisionInput = z.infer<typeof treatmentPlanDecisionSchema>;

export type PricedPlanItem = TreatmentPlanItemInput & {
  item_key: string;
  currency: string;
  unit_price: number;
  line_subtotal: number;
  pricing_source: 'clinic_service' | 'manual_estimate';
  status: PlanItemStatus;
};

export type TreatmentPlanCostSnapshot = {
  currency: string;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total: number;
};

function cents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100);
}

function money(value: number): number {
  return cents(value) / 100;
}

export function calculateTreatmentPlanCost(
  items: readonly Pick<PricedPlanItem, 'line_subtotal'>[],
  discountAmount: number,
  taxAmount: number,
  currency: string,
): TreatmentPlanCostSnapshot {
  const subtotalCents = items.reduce((sum, item) => sum + cents(item.line_subtotal), 0);
  const discountCents = cents(discountAmount);
  const taxCents = cents(taxAmount);
  if (subtotalCents > 999_999_999_999 || discountCents > 999_999_999_999 || taxCents > 999_999_999_999) {
    throw new Error('PLAN_AMOUNT_OUT_OF_RANGE');
  }
  if (discountCents > subtotalCents) throw new Error('DISCOUNT_EXCEEDS_SUBTOTAL');
  if (subtotalCents - discountCents + taxCents > 999_999_999_999) throw new Error('PLAN_AMOUNT_OUT_OF_RANGE');
  return {
    currency: currency.toUpperCase(),
    subtotal: subtotalCents / 100,
    discount_amount: discountCents / 100,
    tax_amount: taxCents / 100,
    total: (subtotalCents - discountCents + taxCents) / 100,
  };
}

export function priceTreatmentPlanItems(
  items: readonly TreatmentPlanItemInput[],
  catalog: readonly {
    id: string;
    name: string;
    price: number | null;
    pricing_type: string;
    active: boolean;
    deleted_at?: string | null;
  }[],
  currency: string,
  allowManualEstimate: boolean,
): PricedPlanItem[] {
  return items.map((item) => {
    const service = item.service_id ? catalog.find((entry) => entry.id === item.service_id) : undefined;
    if (item.service_id && !service) throw new Error('PLAN_SERVICE_NOT_FOUND');
    if (service && (!service.active || service.deleted_at)) throw new Error('PLAN_SERVICE_INACTIVE');

    const catalogPrice = service?.price;
    const useManual = item.unit_price_override != null;
    if (useManual && !allowManualEstimate) throw new Error('TREATMENT_ESTIMATE_PERMISSION_REQUIRED');

    let unitPrice: number;
    let pricingSource: PricedPlanItem['pricing_source'];
    if (useManual) {
      unitPrice = item.unit_price_override as number;
      pricingSource = 'manual_estimate';
    } else if (catalogPrice != null && Number.isFinite(catalogPrice) && service?.pricing_type !== 'range' && service?.pricing_type !== 'case_by_case') {
      unitPrice = catalogPrice;
      pricingSource = 'clinic_service';
    } else {
      throw new Error('PLAN_ESTIMATE_REQUIRED');
    }

    const resolvedName = service?.name ?? item.service_name;
    const quantity = money(item.quantity);
    if (quantity <= 0) throw new Error('INVALID_PLAN_QUANTITY');
    const lineSubtotal = money(unitPrice * quantity);
    if (cents(lineSubtotal) > 999_999_999_999) throw new Error('PLAN_AMOUNT_OUT_OF_RANGE');
    return {
      ...item,
      quantity,
      item_key: item.item_key ?? crypto.randomUUID(),
      service_name: resolvedName,
      currency: currency.toUpperCase(),
      unit_price: money(unitPrice),
      line_subtotal: lineSubtotal,
      pricing_source: pricingSource,
      status: 'required',
    };
  });
}

