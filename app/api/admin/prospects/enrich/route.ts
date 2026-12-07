import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import {
  enrichProspect,
  ProspectEnrichmentError,
  type ProspectEnrichmentInput,
} from '@/lib/services/prospecting/enrichProspect';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const maxDuration = 120;

const BATCH_SIZE = 10;
const PROCESS_CONCURRENCY = 5;
const idSchema = z.string().uuid();
const requestSchema = z.union([
  z.object({ prospectId: idSchema }).strict(),
  z.object({
    prospectIds: z.array(idSchema).min(1).max(BATCH_SIZE),
    batch: z.literal(true).optional(),
  }).strict(),
  z.object({ batch: z.literal(true), cursor: idSchema.optional() }).strict(),
]);

type ProspectRecord = ProspectEnrichmentInput & {
  id: string;
  status: string;
  phone: string | null;
  email: string | null;
  website: string | null;
  metadata: unknown;
};

type EnrichmentDetail = {
  prospectId: string;
  success: boolean;
  error?: string;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
};

function metadataRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

function errorMessage(error: unknown): string {
  if (error instanceof ProspectEnrichmentError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return 'تعذّر إثراء بيانات العيادة بسبب خطأ غير معروف.';
}

async function recordFailure(prospect: ProspectRecord, reason: string): Promise<string> {
  const metadata = metadataRecord(prospect.metadata);
  metadata.enrichment_attempted_at = new Date().toISOString();
  metadata.enrichment_failed_reason = reason;

  const { error } = await supabaseAdmin
    .from('prospects')
    .update({ metadata })
    .eq('id', prospect.id)
    .eq('status', 'needs_enrichment');
  return error ? `${reason} تعذّر حفظ سبب الفشل: ${error.message}` : reason;
}

async function processProspect(id: string): Promise<EnrichmentDetail> {
  const { data, error } = await supabaseAdmin
    .from('prospects')
    .select('id, clinic_name, city, status, phone, email, website, metadata')
    .eq('id', id)
    .maybeSingle();

  if (error) return { prospectId: id, success: false, error: `تعذّر تحميل العيادة: ${error.message}` };
  if (!data) return { prospectId: id, success: false, error: 'العيادة المحتملة غير موجودة.' };

  const prospect = data as ProspectRecord;
  if (prospect.status !== 'needs_enrichment') {
    return { prospectId: id, success: false, error: 'هذه العيادة ليست بحالة بحاجة إلى إثراء.' };
  }

  let enrichment;
  try {
    enrichment = await enrichProspect(prospect);
  } catch (caughtError) {
    const reason = errorMessage(caughtError);
    return {
      prospectId: id,
      success: false,
      error: await recordFailure(prospect, reason),
    };
  }

  if (!enrichment) {
    const reason = 'لم نعثر على بيانات تواصل إضافية موثوقة.';
    return {
      prospectId: id,
      success: false,
      error: await recordFailure(prospect, reason),
    };
  }

  const metadata = metadataRecord(prospect.metadata);
  metadata.enrichment_source = enrichment.sourceUrl;
  metadata.enrichment_confidence = enrichment.confidence;
  metadata.enriched_at = new Date().toISOString();
  delete metadata.enrichment_attempted_at;
  delete metadata.enrichment_failed_reason;

  const { data: updated, error: updateError } = await supabaseAdmin
    .from('prospects')
    .update({
      phone: enrichment.phone ?? prospect.phone,
      email: enrichment.email ?? prospect.email,
      website: enrichment.website ?? prospect.website,
      status: 'new',
      metadata,
    })
    .eq('id', id)
    .eq('status', 'needs_enrichment')
    .select('id')
    .maybeSingle();

  if (updateError) {
    const reason = `تعذّر حفظ بيانات التواصل: ${updateError.message}`;
    return { prospectId: id, success: false, error: await recordFailure(prospect, reason) };
  }
  if (!updated) {
    return { prospectId: id, success: false, error: 'تغيّرت حالة العيادة أثناء الإثراء ولم تُحفظ البيانات.' };
  }

  return {
    prospectId: id,
    success: true,
    phone: enrichment.phone,
    email: enrichment.email,
    website: enrichment.website,
  };
}

async function processIds(ids: string[]): Promise<EnrichmentDetail[]> {
  const details: EnrichmentDetail[] = [];
  for (let index = 0; index < ids.length; index += PROCESS_CONCURRENCY) {
    const group = ids.slice(index, index + PROCESS_CONCURRENCY);
    details.push(...await Promise.all(group.map(processProspect)));
  }
  return details;
}

export async function POST(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: 'يجب إرسال JSON صالح.' }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: 'أرسل معرّف عيادة صالحاً أو دفعة من 1 إلى 10 عيادات.' }, { status: 400 });
  }

  let ids: string[];
  let nextCursor: string | null = null;
  if ('prospectId' in parsed.data) {
    ids = [parsed.data.prospectId];
  } else if ('prospectIds' in parsed.data) {
    ids = Array.from(new Set(parsed.data.prospectIds));
  } else {
    let query = supabaseAdmin
      .from('prospects')
      .select('id')
      .eq('status', 'needs_enrichment')
      .order('id', { ascending: true })
      .limit(BATCH_SIZE);
    const cursor = 'cursor' in parsed.data ? parsed.data.cursor : undefined;
    if (cursor) query = query.gt('id', cursor);

    const { data, error } = await query;
    if (error) {
      return NextResponse.json({ error: `تعذّر تحميل العيادات: ${error.message}` }, { status: 500 });
    }
    ids = (data ?? []).map((row: { id: string }) => row.id);
    if (ids.length === BATCH_SIZE) nextCursor = ids[ids.length - 1];
  }

  const details = await processIds(ids);
  return NextResponse.json({
    enriched: details.filter((detail) => detail.success).length,
    failed: details.filter((detail) => !detail.success).length,
    details,
    ...(nextCursor ? { nextCursor } : {}),
  });
}
