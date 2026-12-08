import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import {
  enrichProspect,
  ProspectEnrichmentError,
  type ProspectEnrichmentInput,
  type ProspectEnrichment,
} from '@/lib/services/prospecting/enrichProspect';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const maxDuration = 120;

const BATCH_SIZE = 5;
const PROCESS_CONCURRENCY = 2;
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

type ProcessResult = {
  detail: EnrichmentDetail;
  responseStatus?: 400 | 404 | 409 | 500;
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

function savePhoneReview(metadata: Record<string, unknown>, enrichment: ProspectEnrichment | null): void {
  const review = enrichment?.phoneReview;
  if (!review) return;
  metadata.phone_validation = {
    status: 'needs_review',
    phone: review.phone,
    detected_country: review.country,
    reason: review.reason,
    source_url: review.sourceUrl,
  };
}

async function recordFailure(
  prospect: ProspectRecord,
  reason: string,
  enrichment: ProspectEnrichment | null = null,
): Promise<string> {
  const metadata = metadataRecord(prospect.metadata);
  metadata.enrichment_attempted_at = new Date().toISOString();
  metadata.enrichment_failed_reason = reason;
  savePhoneReview(metadata, enrichment);

  const { error } = await supabaseAdmin
    .from('prospects')
    .update({ metadata })
    .eq('id', prospect.id)
    .eq('status', 'needs_enrichment');
  return error ? `${reason} تعذّر حفظ سبب الفشل: ${error.message}` : reason;
}

async function processProspect(id: string): Promise<ProcessResult> {
  const { data, error } = await supabaseAdmin
    .from('prospects')
    .select('id, clinic_name, city, country, status, phone, email, website, metadata')
    .eq('id', id)
    .maybeSingle();

  if (error) {
    return {
      detail: { prospectId: id, success: false, error: `تعذّر تحميل العيادة: ${error.message}` },
      responseStatus: 500,
    };
  }
  if (!data) {
    return {
      detail: { prospectId: id, success: false, error: 'العيادة المحتملة غير موجودة.' },
      responseStatus: 404,
    };
  }

  const prospect = data as ProspectRecord;
  if (prospect.status !== 'needs_enrichment') {
    return {
      detail: { prospectId: id, success: false, error: 'هذه العيادة ليست بحالة بحاجة إلى إثراء.' },
      responseStatus: 400,
    };
  }

  let enrichment;
  try {
    enrichment = await enrichProspect(prospect);
  } catch (caughtError) {
    const reason = errorMessage(caughtError);
    return {
      detail: { prospectId: id, success: false, error: await recordFailure(prospect, reason) },
    };
  }

  if (!enrichment) {
    const reason = 'لم نعثر على بيانات تواصل إضافية موثوقة.';
    return {
      detail: { prospectId: id, success: false, error: await recordFailure(prospect, reason) },
    };
  }

  if (!enrichment.phone && !enrichment.email && !enrichment.website) {
    const reason = 'لم نعثر على بيانات تواصل إضافية موثوقة.';
    return {
      detail: { prospectId: id, success: false, error: await recordFailure(prospect, reason, enrichment) },
    };
  }

  const metadata = metadataRecord(prospect.metadata);
  metadata.enrichment_source = enrichment.sourceUrl;
  metadata.enrichment_confidence = enrichment.confidence;
  metadata.enriched_at = new Date().toISOString();
  savePhoneReview(metadata, enrichment);
  if (enrichment.phone && !enrichment.phoneReview) delete metadata.phone_validation;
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
    return {
      detail: { prospectId: id, success: false, error: await recordFailure(prospect, reason, enrichment) },
      responseStatus: 500,
    };
  }
  if (!updated) {
    return {
      detail: { prospectId: id, success: false, error: 'تغيّرت حالة العيادة أثناء الإثراء ولم تُحفظ البيانات.' },
      responseStatus: 409,
    };
  }

  return {
    detail: {
      prospectId: id,
      success: true,
      phone: enrichment.phone,
      email: enrichment.email,
      website: enrichment.website,
    },
  };
}

async function processIds(ids: string[]): Promise<ProcessResult[]> {
  const results: ProcessResult[] = [];
  for (let index = 0; index < ids.length; index += PROCESS_CONCURRENCY) {
    const group = ids.slice(index, index + PROCESS_CONCURRENCY);
    results.push(...await Promise.all(group.map(processProspect)));
  }
  return results;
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
    return NextResponse.json({ error: 'أرسل معرّف عيادة صالحاً أو دفعة من 1 إلى 5 عيادات.' }, { status: 400 });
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

  const results = await processIds(ids);
  const details = results.map((result) => result.detail);
  const responseStatus = 'prospectId' in parsed.data
    ? results[0]?.responseStatus
    : undefined;
  return NextResponse.json({
    enriched: details.filter((detail) => detail.success).length,
    failed: details.filter((detail) => !detail.success).length,
    details,
    ...(responseStatus ? { error: details[0]?.error } : {}),
    ...(nextCursor ? { nextCursor } : {}),
  }, { status: responseStatus ?? 200 });
}
