import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import {
  NEEDS_ENRICHMENT_CODE,
  NEEDS_ENRICHMENT_MESSAGE,
} from '@/lib/services/prospecting/prospectEmail';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { recordGrowthAcquisitionEvent } from '@/lib/analytics/growthAcquisitionEvents';

const paramsSchema = z.string().uuid();
const actionSchema = z.object({
  action: z.enum(['opened', 'replied', 'meeting', 'no_reply', 'rejected']),
}).strict();
const editSchema = z.object({
  clinic_name: z.string().trim().min(2).max(200).optional(),
  phone: z.preprocess(
    (value) => typeof value === 'string' && !value.trim() ? null : value,
    z.string().trim().max(50).nullable().optional(),
  ),
  country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).optional(),
  email: z.preprocess(
    (value) => typeof value === 'string' && !value.trim() ? null : value,
    z.string().trim().email().max(254).nullable().optional(),
  ),
  website: z.preprocess(
    (value) => typeof value === 'string' && !value.trim() ? null : value,
    z.string().trim().url().max(2048).nullable().optional(),
  ),
}).strict().refine(
  (value) => Object.values(value).some((field) => field !== undefined),
  { message: 'يجب إرسال حقل واحد على الأقل للتعديل.' },
);
type ProspectMetadata = Record<string, unknown>;

function metadataRecord(value: unknown): ProspectMetadata {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  return { ...(value as ProspectMetadata) };
}

export async function PATCH(
  req: Request,
  { params }: { params: { id: string } },
) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });

  const id = paramsSchema.safeParse(params.id);
  if (!id.success) return NextResponse.json({ error: 'معرّف العيادة غير صالح.' }, { status: 400 });

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: 'يجب إرسال JSON صالح.' }, { status: 400 });
  }
  const parsedEdit = editSchema.safeParse(payload);
  if (parsedEdit.success) {
    const updates: {
      clinic_name?: string;
      phone?: string | null;
      country?: string;
      email?: string | null;
      website?: string | null;
    } = {};
    if (parsedEdit.data.clinic_name !== undefined) updates.clinic_name = parsedEdit.data.clinic_name;
    if (parsedEdit.data.phone !== undefined) updates.phone = parsedEdit.data.phone;
    if (parsedEdit.data.country !== undefined) updates.country = parsedEdit.data.country;
    if (parsedEdit.data.email !== undefined) updates.email = parsedEdit.data.email;
    if (parsedEdit.data.website !== undefined) updates.website = parsedEdit.data.website;

    const { data, error } = await supabaseAdmin
      .from('prospects')
      .update(updates)
      .eq('id', id.data)
      .select('id, clinic_name, phone, country, email, website')
      .maybeSingle();
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: 'العيادة المحتملة غير موجودة.' }, { status: 404 });
    }
    return NextResponse.json({ data });
  }

  const parsedAction = actionSchema.safeParse(payload);
  if (!parsedAction.success) {
    return NextResponse.json({ error: 'بيانات التعديل أو إجراء التواصل غير صالح.' }, { status: 400 });
  }

  const { data: prospect, error: loadError } = await supabaseAdmin
    .from('prospects')
    .select('id, status, metadata, phone, email, website')
    .eq('id', id.data)
    .maybeSingle();
  if (loadError) {
    return NextResponse.json({ error: loadError.message }, { status: 500 });
  }
  if (!prospect) {
    return NextResponse.json({ error: 'العيادة المحتملة غير موجودة.' }, { status: 404 });
  }
  if (
    prospect.status === 'needs_enrichment'
    && !prospect.phone?.trim()
  ) {
    return NextResponse.json({
      error: NEEDS_ENRICHMENT_MESSAGE,
      code: NEEDS_ENRICHMENT_CODE,
    }, { status: 409 });
  }

  const metadata = metadataRecord(prospect.metadata);
  let status = prospect.status;
  const now = new Date().toISOString();

  switch (parsedAction.data.action) {
    case 'opened': {
      const previousCount = metadata.whatsapp_sent;
      const count = typeof previousCount === 'number' && Number.isFinite(previousCount) && previousCount > 0
        ? Math.floor(previousCount)
        : 0;
      metadata.last_whatsapp_at = now;
      metadata.whatsapp_sent = count + 1;
      if (status === 'new' || status === 'needs_enrichment') status = 'contacted';
      break;
    }
    case 'replied':
      status = 'replied';
      break;
    case 'meeting':
      status = 'meeting';
      metadata.prospect_qualified_at = now;
      break;
    case 'no_reply':
      metadata.last_whatsapp_no_reply = now;
      break;
    case 'rejected':
      status = 'rejected';
      break;
  }

  const { data, error } = await supabaseAdmin
    .from('prospects')
    .update({ metadata, status })
    .eq('id', id.data)
    .select('id, status, metadata')
    .single();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (parsedAction.data.action === 'opened') {
    await recordGrowthAcquisitionEvent({
      type: 'commercial_visit',
      sourceKey: `prospect_contacted:${id.data}`,
      prospectId: id.data,
      source: 'prospecting_whatsapp',
      metadata: { stage: 'prospect_contacted' },
    });
  } else if (parsedAction.data.action === 'replied') {
    await recordGrowthAcquisitionEvent({
      type: 'commercial_visit',
      sourceKey: `prospect_replied:${id.data}`,
      prospectId: id.data,
      source: 'prospecting_whatsapp',
      metadata: { stage: 'prospect_replied' },
    });
  } else if (parsedAction.data.action === 'meeting') {
    await recordGrowthAcquisitionEvent({
      type: 'commercial_visit',
      sourceKey: `prospect_qualified:${id.data}`,
      prospectId: id.data,
      source: 'prospecting_manual',
      metadata: { stage: 'prospect_qualified' },
    });
  }

  return NextResponse.json({ data });
}
