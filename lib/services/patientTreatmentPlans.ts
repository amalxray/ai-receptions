import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { loadClinicLocalization } from '@/lib/clinic/localization';
import { listCatalogServices } from '@/lib/services/clinicServiceCatalog';
import { authorizeClinicRequest } from '@/lib/services/clinicAuthorization';
import { permissionDenied } from '@/lib/services/permissionGate';
import { writeAuditLog } from '@/lib/services/auditService';
import {
  calculateTreatmentPlanCost,
  priceTreatmentPlanItems,
  type TreatmentPlanDraftInput,
  type TreatmentPlanDecisionInput,
} from '@/lib/patients/treatmentPlans';

export type ClinicalPlanPermission = 'manage_treatment_plans' | 'approve_treatment_plans';

export async function authorizeClinicalPlanAction(
  request: Request,
  clinicId: string,
  permission: ClinicalPlanPermission,
): Promise<{ response: NextResponse | null; userId: string | null }> {
  const authorization = await authorizeClinicRequest(request, clinicId);
  if (!authorization.authorized) {
    return {
      response: NextResponse.json(
        { error: authorization.status === 401 ? 'Unauthorized' : 'Forbidden' },
        { status: authorization.status },
      ),
      userId: null,
    };
  }

  // The flexible permission is necessary but not sufficient: the actor must
  // also be a clinic-linked dental clinician (dentist/hygienist). This lets an
  // owner explicitly delegate a clinical permission without letting an
  // accountant approve a treatment plan by virtue of finance access.
  const denied = await permissionDenied(request, clinicId, permission);
  if (denied) return { response: denied, userId: null };
  const { data: clinician, error } = await supabaseAdmin
    .from('providers')
    .select('id, provider_type')
    .eq('clinic_id', clinicId)
    .eq('user_id', authorization.user.id)
    .is('deleted_at', null)
    .in('provider_type', ['dentist', 'hygienist'])
    // Legacy clinics can contain multiple active provider rows for one owner.
    // Select one deterministically instead of calling maybeSingle() on an
    // unbounded result set (PostgREST returns PGRST116 for multiple rows).
    .order('id', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) {
    return { response: NextResponse.json({ error: 'CLINICAL_PROVIDER_LOOKUP_FAILED' }, { status: 503 }), userId: null };
  }
  if (!clinician || !['dentist', 'hygienist'].includes(String(clinician.provider_type))) {
    return { response: NextResponse.json({ error: 'CLINICAL_PROVIDER_REQUIRED' }, { status: 403 }), userId: null };
  }
  if (authorization.role === 'accountant') {
    return { response: NextResponse.json({ error: 'CLINICAL_APPROVAL_NOT_ALLOWED_FOR_ACCOUNTANT' }, { status: 403 }), userId: null };
  }
  return { response: null, userId: authorization.user.id };
}

export async function authorizeTreatmentEstimateAction(
  request: Request,
  clinicId: string,
): Promise<{ response: NextResponse | null; userId: string | null }> {
  const authorization = await authorizeClinicRequest(request, clinicId);
  if (!authorization.authorized) {
    return {
      response: NextResponse.json(
        { error: authorization.status === 401 ? 'Unauthorized' : 'Forbidden' },
        { status: authorization.status },
      ),
      userId: null,
    };
  }
  const denied = await permissionDenied(request, clinicId, 'manage_treatment_estimates');
  return { response: denied, userId: denied ? null : authorization.user.id };
}

export async function patientBelongsToClinic(clinicId: string, patientId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('patients')
    .select('id')
    .eq('clinic_id', clinicId)
    .eq('id', patientId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw new Error('PATIENT_LOOKUP_FAILED');
  return Boolean(data);
}

export async function prepareTreatmentPlanDraft(
  clinicId: string,
  input: TreatmentPlanDraftInput,
  allowManualEstimate = false,
) {
  const needsEstimatePermission = input.discount_amount > 0 || input.tax_amount > 0
    || input.items.some((item) => !item.service_id || item.unit_price_override != null);
  if (needsEstimatePermission && !allowManualEstimate) throw new Error('TREATMENT_ESTIMATE_PERMISSION_REQUIRED');

  const [catalog, localization] = await Promise.all([
    listCatalogServices(clinicId),
    loadClinicLocalization(clinicId),
  ]);
  const currency = localization.currency.toUpperCase();
  const pricedItems = priceTreatmentPlanItems(input.items, catalog, currency, allowManualEstimate);
  const cost = calculateTreatmentPlanCost(pricedItems, input.discount_amount, input.tax_amount, currency);
  return { pricedItems, cost, currency };
}

export function treatmentDraftNeedsEstimatePermission(input: TreatmentPlanDraftInput): boolean {
  return input.discount_amount > 0 || input.tax_amount > 0
    || input.items.some((item) => !item.service_id || item.unit_price_override != null);
}

export async function getPatientTreatmentPlans(clinicId: string, patientId: string, planId?: string) {
  let planQuery = supabaseAdmin
    .from('patient_treatment_plans')
    .select('*')
    .eq('clinic_id', clinicId)
    .eq('patient_id', patientId)
    .order('created_at', { ascending: false });
  if (planId) planQuery = planQuery.eq('id', planId);
  const { data: plans, error: planError } = await planQuery;
  if (planError) throw new Error('PLAN_READ_FAILED');
  const planRows = plans ?? [];
  if (!planRows.length) return [];

  const planIds = planRows.map((plan: { id: string }) => String(plan.id));
  const { data: versions, error: versionError } = await supabaseAdmin
    .from('patient_treatment_plan_versions')
    .select('*')
    .eq('clinic_id', clinicId)
    .in('plan_id', planIds)
    .order('version_number', { ascending: false });
  if (versionError) throw new Error('PLAN_VERSION_READ_FAILED');
  const versionRows = versions ?? [];
  const versionIds = versionRows.map((version: { id: string }) => String(version.id));

  const [itemsResult, approvalsResult] = versionIds.length
    ? await Promise.all([
        supabaseAdmin.from('patient_treatment_plan_items').select('*').eq('clinic_id', clinicId).in('version_id', versionIds).order('stage_number').order('sort_order'),
        supabaseAdmin.from('patient_treatment_plan_approvals').select('*').eq('clinic_id', clinicId).in('version_id', versionIds).order('recorded_at', { ascending: false }),
      ])
    : [{ data: [], error: null }, { data: [], error: null }];
  if (itemsResult.error) throw new Error('PLAN_ITEM_READ_FAILED');
  if (approvalsResult.error) throw new Error('PLAN_APPROVAL_READ_FAILED');

  const itemsByVersion = new Map<string, Record<string, unknown>[]>();
  for (const item of itemsResult.data ?? []) {
    const key = String((item as { version_id: string }).version_id);
    itemsByVersion.set(key, [...(itemsByVersion.get(key) ?? []), item as Record<string, unknown>]);
  }
  const approvalsByVersion = new Map<string, Record<string, unknown>[]>();
  for (const approval of approvalsResult.data ?? []) {
    const key = String((approval as { version_id: string }).version_id);
    approvalsByVersion.set(key, [...(approvalsByVersion.get(key) ?? []), approval as Record<string, unknown>]);
  }
  const versionsByPlan = new Map<string, Record<string, unknown>[]>();
  for (const version of versionRows) {
    const row = version as Record<string, unknown>;
    const id = String(row.id);
    const key = String(row.plan_id);
    const enriched = {
      ...row,
      items: itemsByVersion.get(id) ?? [],
      approvals: approvalsByVersion.get(id) ?? [],
    };
    versionsByPlan.set(key, [...(versionsByPlan.get(key) ?? []), enriched]);
  }
  return planRows.map((plan: Record<string, unknown>) => ({
    ...plan,
    versions: versionsByPlan.get(String(plan.id)) ?? [],
  }));
}

export async function persistTreatmentPlanDraft(params: {
  mode: 'create' | 'update' | 'revise';
  clinicId: string;
  patientId: string;
  actorUserId: string;
  planId?: string;
  versionId?: string;
  input: TreatmentPlanDraftInput;
  allowManualEstimate: boolean;
}) {
  const prepared = await prepareTreatmentPlanDraft(params.clinicId, params.input, params.allowManualEstimate);
  const items = prepared.pricedItems.map((item) => ({
    item_key: item.item_key,
    service_id: item.service_id ?? null,
    service_name_snapshot: item.service_name,
    description: item.description,
    diagnosis: item.diagnosis,
    clinical_note: item.clinical_note,
    treatment_type: item.treatment_type ?? null,
    stage_number: item.stage_number,
    quantity: item.quantity,
    unit_price: item.unit_price,
    line_subtotal: item.line_subtotal,
    pricing_source: item.pricing_source,
    tooth_assignment: item.tooth_assignment,
  }));
  const { data, error } = await supabaseAdmin.rpc('save_patient_treatment_plan_draft', {
    p_mode: params.mode,
    p_clinic_id: params.clinicId,
    p_patient_id: params.patientId,
    p_actor_user_id: params.actorUserId,
    p_plan_id: params.planId ?? null,
    p_version_id: params.versionId ?? null,
    p_title: params.input.title,
    p_change_summary: params.input.change_summary,
    p_currency: prepared.currency,
    p_subtotal: prepared.cost.subtotal,
    p_discount_amount: prepared.cost.discount_amount,
    p_tax_amount: prepared.cost.tax_amount,
    p_total: prepared.cost.total,
    p_items: items,
  });
  if (error) {
    const errorMap: Record<string, string> = {
      PLAN_NOT_FOUND: 'PLAN_NOT_FOUND',
      PLAN_DRAFT_NOT_FOUND: 'PLAN_DRAFT_NOT_FOUND',
      PLAN_VERSION_ALREADY_OPEN: 'PLAN_VERSION_ALREADY_OPEN',
      PLAN_ITEMS_REQUIRED: 'PLAN_ITEMS_REQUIRED',
      INVALID_PLAN_TOTALS: 'INVALID_PLAN_TOTALS',
    };
    const code = Object.keys(errorMap).find((key) => error.message.includes(key));
    throw new Error(code ?? 'PLAN_SAVE_FAILED');
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.plan_id || !row?.version_id || !Number.isInteger(Number(row.version_number))) {
    throw new Error('PLAN_SAVE_FAILED');
  }
  await writeAuditLog({
    clinicId: params.clinicId,
    actorUserId: params.actorUserId,
    action: params.mode === 'create' ? 'treatment_plan_created' : params.mode === 'revise' ? 'treatment_plan_version_created' : 'treatment_plan_draft_updated',
    resourceType: 'patient_treatment_plans',
    resourceId: String(row.plan_id),
    metadata: { version_id: String(row.version_id), version_number: Number(row.version_number), item_count: items.length },
  });
  return { planId: String(row.plan_id), versionId: String(row.version_id), versionNumber: Number(row.version_number) };
}

export async function validateConsentFiles(clinicId: string, patientId: string, input: TreatmentPlanDecisionInput) {
  const fileIds = [input.consent_document_file_id, input.signature_file_id].filter((id): id is string => Boolean(id));
  if (!fileIds.length) return null;
  const { data, error } = await supabaseAdmin
    .from('medical_files')
    .select('id')
    .eq('clinic_id', clinicId)
    .eq('patient_id', patientId)
    .is('deleted_at', null)
    .in('id', fileIds);
  if (error) return 'CONSENT_FILE_LOOKUP_FAILED';
  const found = new Set((data ?? []).map((row) => String(row.id)));
  return fileIds.every((id) => found.has(id)) ? null : 'CONSENT_FILE_NOT_FOUND';
}

