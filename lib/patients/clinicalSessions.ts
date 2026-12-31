import { z } from 'zod';
import { fdiToothAssignmentSchema, type FdiToothAssignment } from '@/lib/patients/treatmentPlans';

export const SESSION_EXECUTION_STATUSES = ['partial', 'completed', 'not_performed'] as const;
export const SESSION_TOOTH_EXECUTION_STATUSES = ['partial', 'completed'] as const;

export type PlannedProcedureSelection = {
  plan_item_id: string | null;
  tooth_assignment: FdiToothAssignment;
};

export function hasDuplicatePlannedProcedureSelection(
  existing: readonly PlannedProcedureSelection[],
  candidate: PlannedProcedureSelection,
): boolean {
  if (!candidate.plan_item_id) return false;
  const candidateAssignment = candidate.tooth_assignment;
  if (candidateAssignment.scope === 'full_mouth') {
    return existing.some((item) => item.plan_item_id === candidate.plan_item_id);
  }
  const candidateTeeth = candidateAssignment.tooth_numbers;
  return existing.some((item) => {
    if (item.plan_item_id !== candidate.plan_item_id) return false;
    if (item.tooth_assignment.scope === 'full_mouth') return true;
    return item.tooth_assignment.tooth_numbers.some((number) => candidateTeeth.includes(number));
  });
}

const sessionToothExecutionSchema = z.object({
  tooth_number: z.number().int(),
  execution_status: z.enum(SESSION_TOOTH_EXECUTION_STATUSES),
  performed_at: z.string().datetime().optional(),
  note: z.string().trim().max(1000).default(''),
});

const sessionProcedureInputSchema = z.object({
  sort_order: z.number().int().min(0).max(200).default(0),
  plan_id: z.string().uuid().nullable().optional(),
  plan_version_id: z.string().uuid().nullable().optional(),
  plan_item_id: z.string().uuid().nullable().optional(),
  service_id: z.string().uuid().nullable().optional(),
  service_name_snapshot: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(3000),
  diagnosis_snapshot: z.string().trim().max(3000).default(''),
  completion_criterion: z.string().trim().max(2000).default(''),
  tooth_assignment: fdiToothAssignmentSchema,
  execution_status: z.enum(SESSION_EXECUTION_STATUSES),
  performed_quantity: z.number().finite().min(0).max(100000).default(0),
  clinical_note: z.string().trim().max(5000).default(''),
  materials_used: z.array(z.object({
    name: z.string().trim().min(1).max(200),
    quantity: z.string().trim().max(80).default(''),
    note: z.string().trim().max(500).default(''),
  })).max(100).default([]),
  tooth_executions: z.array(sessionToothExecutionSchema).max(52).default([]),
}).superRefine((value, context) => {
  const links = [value.plan_id, value.plan_version_id, value.plan_item_id].filter(Boolean).length;
  if (links !== 0 && links !== 3) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['plan_item_id'], message: 'يجب ربط الإجراء بالخطة والإصدار وعنصر الخطة معاً.' });
  }
  const numbers = value.tooth_executions.map((row) => row.tooth_number);
  if (new Set(numbers).size !== numbers.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['tooth_executions'], message: 'لا تكرر السن ضمن الإجراء نفسه.' });
  }
  if (value.tooth_assignment.scope === 'full_mouth') {
    if (value.execution_status === 'completed' && !value.completion_criterion.trim()) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['completion_criterion'], message: 'يلزم توثيق معيار اكتمال الإجراء شامل الفم.' });
    }
    if (value.tooth_executions.length > 0) context.addIssue({ code: z.ZodIssueCode.custom, path: ['tooth_executions'], message: 'إجراء كامل الفم لا يحمل أسناناً منفردة.' });
    return;
  }
  if (value.execution_status === 'not_performed') {
    if (value.tooth_executions.length > 0) context.addIssue({ code: z.ZodIssueCode.custom, path: ['tooth_executions'], message: 'الإجراء غير المنفذ لا يسجل أسناناً منفذة.' });
    return;
  }
  const assigned = [...value.tooth_assignment.tooth_numbers].sort((a, b) => a - b);
  const executed = [...numbers].sort((a, b) => a - b);
  if (JSON.stringify(assigned) !== JSON.stringify(executed)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['tooth_executions'], message: 'حدد نتيجة تنفيذ لكل سن ضمن نطاق الإجراء.' });
  }
  if (value.execution_status === 'completed' && value.tooth_executions.some((row) => row.execution_status !== 'completed')) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['tooth_executions'], message: 'لا يمكن إعلان الإجراء مكتملاً مع أسنان غير مكتملة.' });
  }
  if (value.execution_status === 'partial' && value.tooth_executions.length > 0 && value.tooth_executions.every((row) => row.execution_status === 'completed')) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['execution_status'], message: 'كل الأسنان مكتملة؛ اختر حالة مكتمل.' });
  }
});

export const treatmentSessionDraftSchema = z.object({
  provider_id: z.string().uuid(),
  appointment_id: z.string().uuid().nullable().optional(),
  occurred_at: z.string().datetime(),
  complaint: z.string().trim().max(4000).default(''),
  visit_reason: z.string().trim().max(4000).default(''),
  examination: z.string().trim().max(8000).default(''),
  diagnosis: z.string().trim().max(8000).default(''),
  clinical_note: z.string().trim().max(10000).default(''),
  follow_up_at: z.string().datetime().nullable().optional(),
  follow_up_note: z.string().trim().max(3000).default(''),
  correction_reason: z.string().trim().max(3000).optional(),
  procedures: z.array(sessionProcedureInputSchema).min(1).max(100),
}).superRefine((value, context) => {
  const selections: PlannedProcedureSelection[] = [];
  value.procedures.forEach((procedure, index) => {
    const assignment: FdiToothAssignment = procedure.tooth_assignment.scope === 'full_mouth'
      ? { system: 'FDI', scope: 'full_mouth', tooth_numbers: [] }
      : { system: 'FDI', scope: 'teeth', tooth_numbers: procedure.tooth_assignment.tooth_numbers ?? [] };
    const candidate = {
      plan_item_id: procedure.plan_item_id ?? null,
      tooth_assignment: assignment,
    };
    if (hasDuplicatePlannedProcedureSelection(selections, candidate)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['procedures', index, 'plan_item_id'],
        message: 'PLAN_ITEM_TOOTH_DUPLICATED_IN_SESSION',
      });
    }
    selections.push(candidate);
  });
});

export type TreatmentSessionDraftInput = z.infer<typeof treatmentSessionDraftSchema>;

export type PlanItemToothProgressSession = {
  status: string;
  procedures?: readonly {
    plan_item_id?: string | null;
    tooth_executions?: readonly {
      tooth_number: number;
      execution_status: 'partial' | 'completed';
    }[];
  }[];
};

export function summarizePlanItemToothProgress(
  sessions: readonly PlanItemToothProgressSession[],
  planItemId: string,
  assignedTeeth: readonly number[],
): { completed: number[]; started: number[]; remaining: number[] } {
  const statusByTooth = new Map<number, 'partial' | 'completed'>();
  for (const session of sessions) {
    if (session.status !== 'finalized') continue;
    for (const procedure of session.procedures ?? []) {
      if (procedure.plan_item_id !== planItemId) continue;
      for (const tooth of procedure.tooth_executions ?? []) {
        if (tooth.execution_status === 'completed' || !statusByTooth.has(tooth.tooth_number)) {
          statusByTooth.set(tooth.tooth_number, tooth.execution_status);
        }
      }
    }
  }

  return {
    completed: assignedTeeth.filter((number) => statusByTooth.get(number) === 'completed'),
    started: assignedTeeth.filter((number) => statusByTooth.get(number) === 'partial'),
    remaining: assignedTeeth.filter((number) => !statusByTooth.has(number)),
  };
}
