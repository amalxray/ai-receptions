import { NextResponse } from 'next/server';
import { authorizeClinicRequest, DATA_ROLES, roleDenied } from '@/lib/services/clinicAuthorization';
import { getSupabaseEnvConfig } from '@/lib/config';
import { rateLimit } from '@/lib/rateLimit';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: Request) {
  const config = getSupabaseEnvConfig();
  if (!config.isConfigured) {
    return errorResponse('خدمة قاعدة البيانات غير مهيأة.', 503);
  }

  const params = new URL(request.url).searchParams;
  const clinicId = params.get('clinic_id')?.trim();
  const patientId = params.get('patient_id')?.trim();
  const medicalFileId = params.get('medical_file_id')?.trim();
  if (!clinicId || !patientId || !medicalFileId) {
    return errorResponse('clinic_id وpatient_id وmedical_file_id مطلوبة.', 400);
  }

  const authorization = await authorizeClinicRequest(request, clinicId);
  if (!authorization.authorized) {
    return errorResponse(
      authorization.status === 401 ? 'Unauthorized' : 'Forbidden',
      authorization.status,
    );
  }
  const denied = roleDenied(authorization, DATA_ROLES);
  if (denied) return errorResponse('Forbidden', 403);

  const rate = rateLimit(`panorama-results:${authorization.user.id}`, 60, 60_000);
  if (!rate.ok) {
    return NextResponse.json(
      { error: 'تم تجاوز حد الطلبات. حاول مجدداً لاحقاً.' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } },
    );
  }

  const { data: patient, error: patientError } = await supabaseAdmin
    .from('patients')
    .select('id')
    .eq('id', patientId)
    .eq('clinic_id', clinicId)
    .is('deleted_at', null)
    .maybeSingle();
  if (patientError) {
    console.error('[panorama-results] patient lookup failed:', patientError.message);
    return errorResponse('تعذر التحقق من المريض.', 500);
  }
  if (!patient) return errorResponse('المريض غير موجود ضمن هذه العيادة.', 404);

  const { data: medicalFile, error: fileError } = await supabaseAdmin
    .from('medical_files')
    .select('id, medical_category')
    .eq('id', medicalFileId)
    .eq('clinic_id', clinicId)
    .eq('patient_id', patientId)
    .is('deleted_at', null)
    .maybeSingle();
  if (fileError) {
    console.error('[panorama-results] medical file lookup failed:', fileError.message);
    return errorResponse('تعذر التحقق من ملف الأشعة.', 500);
  }
  if (!medicalFile) return errorResponse('ملف الأشعة غير موجود ضمن هذا المريض.', 404);
  if (medicalFile.medical_category !== 'panorama') {
    return errorResponse('الملف ليس مصنفاً كصورة بانوراما.', 400);
  }

  const [analysisResult, annotationResult] = await Promise.all([
    supabaseAdmin
      .from('medical_image_analyses')
      .select('id, model_version, image_width, image_height, predictions, created_at')
      .eq('clinic_id', clinicId)
      .eq('patient_id', patientId)
      .eq('medical_file_id', medicalFileId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from('ai_training_annotations')
      .select('id, image_width, image_height, annotations, created_at')
      .eq('clinic_id', clinicId)
      .eq('patient_id', patientId)
      .eq('medical_file_id', medicalFileId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (analysisResult.error) {
    console.error('[panorama-results] analysis lookup failed:', analysisResult.error.message);
    return errorResponse('تعذر استرجاع نتائج تحليل الأشعة.', 500);
  }
  if (annotationResult.error) {
    console.error('[panorama-results] annotation lookup failed:', annotationResult.error.message);
    return errorResponse('تعذر استرجاع علامات الأشعة المحفوظة.', 500);
  }

  return NextResponse.json(
    {
      data: {
        analysis: analysisResult.data,
        annotations: annotationResult.data,
      },
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
