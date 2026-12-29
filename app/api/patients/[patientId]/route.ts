import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getSupabaseEnvConfig } from '@/lib/config';
import { authorizeClinicRequest } from '@/lib/services/clinicAuthorization';
import { permissionDenied } from '@/lib/services/permissionGate';
import { toPatientShape } from '@/lib/services/patientShape';
import { deleteDemoPatient, getDemoPatients, updateDemoPatient, demoFallbackAllowed } from '@/lib/demoState';
import { canClosePatientTreatment, getPatientTreatmentStatus } from '@/components/dashboard/patients/smartProfile';

/**
 * B51-D — fail-closed answer when the deployment has no Supabase env: in-memory
 * demo rows are development/test only, so production never answers with fakes.
 */
const NOT_CONFIGURED_RESPONSE = {
  error: 'قاعدة البيانات غير مُهيّأة على هذا النشر — تعذّر تنفيذ الطلب',
  code: 'NOT_CONFIGURED',
} as const;

/** `patients.id` is a `uuid` column — see 20260721_initial_schema.sql. */
const PATIENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNPAID_TREATMENT_ERROR = 'لا يمكن إنهاء العلاج قبل سداد كامل الفاتورة';

function isTreatmentClosure(existingMetadata: unknown, nextMetadata: unknown): boolean {
  return getPatientTreatmentStatus(existingMetadata) !== 'closed'
    && getPatientTreatmentStatus(nextMetadata) === 'closed';
}

/**
 * B37 — single-patient read.
 *
 * Before this handler existed, the patient detail page had no option but to call
 * `GET /api/patients` and `.find()` the row client-side. That list route caps its
 * result at the newest 50 patients (`app/api/patients/route.ts` → `.limit(50)`),
 * so every patient beyond the 50th newest rendered as "المريض غير موجود في هذه
 * العيادة" — a silent reachability cliff that grows with the clinic (amal-x-ray
 * center was already at 43/50). This handler is keyed by the patient id, so it
 * cannot inherit that cap.
 *
 * The row is always fetched with `clinic_id` in the WHERE clause: a patient that
 * exists under another tenant answers 404, never 200 and never "forbidden"
 * (which would leak existence across tenants).
 */
export async function GET(request: Request) {
  const { pathname, searchParams } = new URL(request.url);
  const patientId = pathname.split('/').filter(Boolean).pop();
  const clinicId = searchParams.get('clinic_id');

  if (!patientId) {
    return NextResponse.json({ error: 'Patient id is required' }, { status: 400 });
  }
  if (!clinicId) {
    return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });
  }

  const config = getSupabaseEnvConfig();
  if (!config.isConfigured) {
    // B51-D — demo data is development/test only.
    if (!demoFallbackAllowed()) {
      return NextResponse.json(NOT_CONFIGURED_RESPONSE, { status: 503 });
    }
    const demo = getDemoPatients().find((patient) => patient.id === patientId && patient.clinic_id === clinicId);
    if (!demo) {
      return NextResponse.json({ error: 'Patient not found' }, { status: 404 });
    }
    return NextResponse.json(demo);
  }

  const authorization = await authorizeClinicRequest(request, clinicId);
  if (!authorization.authorized) {
    return NextResponse.json({ error: authorization.status === 401 ? 'Unauthorized' : 'Forbidden' }, { status: authorization.status });
  }
  const permission = await permissionDenied(request, clinicId, 'view_patients');
  if (permission) return permission;

  // Only checked after authorization: a malformed id must not reach Postgres as
  // a 22P02 "invalid input syntax for type uuid" (which surfaces as a 500), and
  // existence must never be disclosed to unauthenticated callers.
  if (!PATIENT_ID_PATTERN.test(patientId)) {
    return NextResponse.json({ error: 'Patient not found' }, { status: 404 });
  }

  const supabase = supabaseAdmin;
  const { data, error } = await supabase
    .from('patients')
    .select('*')
    .eq('id', patientId)
    .eq('clinic_id', clinicId)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: 'Patient not found' }, { status: 404 });
  }

  return NextResponse.json(toPatientShape(data));
}

export async function PUT(request: Request) {
  const { pathname, searchParams } = new URL(request.url);
  const patientId = pathname.split('/').filter(Boolean).pop();
  const clinicId = searchParams.get('clinic_id');
  const body = await request.json();

  if (!patientId) {
    return NextResponse.json({ error: 'Patient id is required' }, { status: 400 });
  }
  if (!clinicId) {
    return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });
  }

  const config = getSupabaseEnvConfig();
  if (!config.isConfigured) {
    // B51-D — no silent demo writes in production.
    if (!demoFallbackAllowed()) {
      return NextResponse.json(NOT_CONFIGURED_RESPONSE, { status: 503 });
    }
    const existing = getDemoPatients().find((patient) => patient.id === patientId && patient.clinic_id === clinicId);
    if (!existing) {
      return NextResponse.json({ error: 'Patient not found' }, { status: 404 });
    }
    const existingMeta = (existing.metadata as Record<string, unknown> | undefined) ?? {};
    const hasLegacySessionsUpdate =
      body.metadata &&
      typeof body.metadata === 'object' &&
      Object.prototype.hasOwnProperty.call(body.metadata, 'sessions');
    if (hasLegacySessionsUpdate) {
      return NextResponse.json(
        { error: 'LEGACY_PATIENT_SESSIONS_READ_ONLY' },
        { status: 409 },
      );
    }
    const hasTreatmentLifecycleWrite =
      body.metadata &&
      typeof body.metadata === 'object' &&
      ['episodes', 'current_episode_id', 'treatment_closure', 'file_closure'].some((key) =>
        Object.prototype.hasOwnProperty.call(body.metadata, key)
      );
    if (hasTreatmentLifecycleWrite) {
      return NextResponse.json(
        { error: 'PATIENT_TREATMENT_LIFECYCLE_USE_CLOSE_API' },
        { status: 409 },
      );
    }
    const mergedMeta = {
      ...existingMeta,
      source: body.source ?? existingMeta.source ?? 'موقع الويب',
      status: body.status ?? existingMeta.status ?? 'جديد',
      ...(body.metadata && typeof body.metadata === 'object' ? body.metadata : {}),
      ...(body.date_of_birth !== undefined ? { date_of_birth: body.date_of_birth } : {}),
    };

    if (isTreatmentClosure(existingMeta, mergedMeta) && !canClosePatientTreatment(existingMeta)) {
      return NextResponse.json({ error: UNPAID_TREATMENT_ERROR }, { status: 400 });
    }

    const updated = updateDemoPatient(patientId, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.email !== undefined ? { email: body.email } : {}),
      ...(body.phone !== undefined ? { phone: body.phone } : {}),
      ...(body.notes !== undefined ? { notes: body.notes } : {}),
      source: mergedMeta.source as string,
      status: mergedMeta.status as string,
      metadata: mergedMeta,
    });
    if (!updated) {
      return NextResponse.json({ error: 'Patient not found' }, { status: 404 });
    }
    return NextResponse.json(updated);
  }

  const authorization = await authorizeClinicRequest(request, clinicId);
  if (!authorization.authorized) {
    return NextResponse.json({ error: authorization.status === 401 ? 'Unauthorized' : 'Forbidden' }, { status: authorization.status });
  }
  const permission = await permissionDenied(request, clinicId, 'manage_patients');
  if (permission) return permission;

  const supabase = supabaseAdmin;

  // Fetch current metadata to preserve existing fields
  const { data: currentPatient, error: currentPatientError } = await supabase
    .from('patients')
    .select('metadata')
    .eq('id', patientId)
    .eq('clinic_id', clinicId)
    .maybeSingle();

  if (currentPatientError) {
    return NextResponse.json({ error: currentPatientError.message }, { status: 500 });
  }
  if (!currentPatient) {
    return NextResponse.json({ error: 'Patient not found' }, { status: 404 });
  }

  const existingMeta = (currentPatient?.metadata as Record<string, unknown> | undefined) ?? {};
  const hasLegacySessionsUpdate =
    body.metadata &&
    typeof body.metadata === 'object' &&
    Object.prototype.hasOwnProperty.call(body.metadata, 'sessions');
  if (hasLegacySessionsUpdate) {
    return NextResponse.json(
      { error: 'LEGACY_PATIENT_SESSIONS_READ_ONLY' },
      { status: 409 },
    );
  }
  const hasTreatmentLifecycleWrite =
    body.metadata &&
    typeof body.metadata === 'object' &&
    ['episodes', 'current_episode_id', 'treatment_closure', 'file_closure'].some((key) =>
    Object.prototype.hasOwnProperty.call(body.metadata, key)
    );
  if (hasTreatmentLifecycleWrite) {
    return NextResponse.json(
    { error: 'PATIENT_TREATMENT_LIFECYCLE_USE_CLOSE_API' },
    { status: 409 },
    );
  }
  const mergedMeta = {
    ...existingMeta,
    source: body.source ?? existingMeta.source ?? 'موقع الويب',
    status: body.status ?? existingMeta.status ?? 'جديد',
    ...(body.metadata && typeof body.metadata === 'object' ? body.metadata : {}),
    ...(body.date_of_birth !== undefined ? { date_of_birth: body.date_of_birth } : {}),
  };

  if (isTreatmentClosure(existingMeta, mergedMeta)) {
    const { data: balance, error: balanceError } = await supabase
      .from('patient_balances')
      .select('outstanding_amount')
      .eq('clinic_id', clinicId)
      .eq('patient_id', patientId)
      .maybeSingle();

    if (balanceError) {
      return NextResponse.json({ error: balanceError.message }, { status: 500 });
    }

    const outstanding = Number(balance?.outstanding_amount ?? 0);
    if (!Number.isFinite(outstanding)) {
      return NextResponse.json({ error: 'تعذر التحقق من رصيد المريض' }, { status: 500 });
    }
    if (outstanding > 0) {
      return NextResponse.json({ error: UNPAID_TREATMENT_ERROR }, { status: 400 });
    }
  }

  const updateFields: Record<string, unknown> = {
    metadata: mergedMeta,
  };
  if (body.name !== undefined) updateFields.full_name = body.name;
  if (body.email !== undefined) updateFields.email = body.email;
  if (body.phone !== undefined) updateFields.phone_number = body.phone;
  if (body.notes !== undefined) updateFields.notes = body.notes;

  const { data, error } = await supabase.from('patients').update(updateFields).eq('id', patientId).eq('clinic_id', clinicId).select().single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(data);
}

export async function DELETE(request: Request) {
  const { pathname, searchParams } = new URL(request.url);
  const patientId = pathname.split('/').filter(Boolean).pop();
  const clinicId = searchParams.get('clinic_id');

  if (!patientId) {
    return NextResponse.json({ error: 'Patient id is required' }, { status: 400 });
  }
  if (!clinicId) {
    return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });
  }

  const config = getSupabaseEnvConfig();
  if (!config.isConfigured) {
    // B51-D — deleting from in-memory demo state must never happen in production.
    if (!demoFallbackAllowed()) {
      return NextResponse.json(NOT_CONFIGURED_RESPONSE, { status: 503 });
    }
    const deleted = deleteDemoPatient(patientId);
    if (!deleted) {
      return NextResponse.json({ error: 'Patient not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  }

  const authorization = await authorizeClinicRequest(request, clinicId);
  if (!authorization.authorized) {
    return NextResponse.json({ error: authorization.status === 401 ? 'Unauthorized' : 'Forbidden' }, { status: authorization.status });
  }
  const permission = await permissionDenied(request, clinicId, 'delete_patients');
  if (permission) return permission;

  const supabase = supabaseAdmin;
  const { error } = await supabase.from('patients').delete().eq('id', patientId).eq('clinic_id', clinicId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
