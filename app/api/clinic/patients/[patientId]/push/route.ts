import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeClinicRequest } from '@/lib/services/clinicAuthorization';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { sendManualPushToPatient } from '@/lib/services/webPush';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function optionalText(max: number, fallback: string) {
  return z.preprocess(
    (value) => typeof value !== 'string' || value.trim() === '' ? undefined : value,
    z.string().trim().max(max).optional().default(fallback),
  );
}

const requestSchema = z.object({
  clinic_id: z.string().uuid(),
  title: optionalText(80, 'تذكير من العيادة'),
  body: optionalText(240, 'لديك تحديث بخصوص موعدك'),
  url: z.string().url().max(2048).optional(),
});

export async function POST(req: Request, { params }: { params: { patientId: string } }) {
  // Empty bodies are valid for the manual default notification; clinic_id is
  // still required to preserve tenant-scoped authorization.
  const rawBody = await req.json().catch(() => ({}));
  const parsed = requestSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    const rawRecord = rawBody && typeof rawBody === 'object' ? rawBody as Record<string, unknown> : {};
    if (!rawRecord.clinic_id) {
      return NextResponse.json({ error: 'clinic_id is required for tenant authorization', code: 'CLINIC_ID_REQUIRED' }, { status: 400 });
    }
    return NextResponse.json({ error: 'Invalid notification request', code: 'INVALID_NOTIFICATION_REQUEST' }, { status: 400 });
  }

  const authorization = await authorizeClinicRequest(req, parsed.data.clinic_id);
  if (!authorization.authorized) return NextResponse.json({ error: 'Unauthorized' }, { status: authorization.status });
  if (!['owner', 'admin'].includes(authorization.role ?? '')) {
    return NextResponse.json({ error: 'Only owners and admins can send patient notifications' }, { status: 403 });
  }

  const { data: patient, error: patientError } = await supabaseAdmin
    .from('patients')
    .select('id')
    .eq('id', params.patientId)
    .eq('clinic_id', parsed.data.clinic_id)
    .is('deleted_at', null)
    .maybeSingle();
  if (patientError || !patient) return NextResponse.json({ error: 'Patient not found' }, { status: 404 });

  const result = await sendManualPushToPatient({
    clinicId: parsed.data.clinic_id,
    patientId: patient.id,
    payload: { title: parsed.data.title, body: parsed.data.body, url: parsed.data.url },
  });
  if (result.skipped) return NextResponse.json({ error: 'لا يوجد اشتراك إشعارات لهذا المريض', data: result }, { status: 404 });
  return NextResponse.json({ data: result });
}
