import { z } from 'zod';

export const prescriptionItemInputSchema = z.object({
  sort_order: z.number().int().min(0).max(100).default(0),
  medication_name: z.string().trim().min(1).max(200),
  strength: z.string().trim().max(100).default(''),
  dosage_form: z.string().trim().max(100).default(''),
  dose: z.string().trim().min(1).max(200),
  route: z.string().trim().min(1).max(120),
  frequency: z.string().trim().min(1).max(200),
  duration: z.string().trim().min(1).max(200),
  quantity: z.string().trim().max(120).default(''),
  refills: z.number().int().min(0).max(99).default(0),
  instructions: z.string().trim().max(3000).default(''),
});

export const prescriptionDraftSchema = z.object({
  provider_id: z.string().uuid().nullable().optional(),
  session_id: z.string().uuid().nullable().optional(),
  diagnosis_snapshot: z.string().trim().max(4000).default(''),
  prescribed_at: z.string().datetime().nullable().optional(),
  items: z.array(prescriptionItemInputSchema).min(1).max(100),
});

export const prescriptionDiscontinuationSchema = z.object({
  version_id: z.string().uuid(),
  item_id: z.string().uuid().nullable().optional(),
  reason: z.string().trim().min(1).max(3000),
});

export type PrescriptionDraftInput = z.infer<typeof prescriptionDraftSchema>;
export type PrescriptionDiscontinuationInput = z.infer<typeof prescriptionDiscontinuationSchema>;
