import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getLeads, createLead, createPublicLead } from '@/lib/services/leads';
import { getSupabaseEnvConfig } from '@/lib/config';
import { demoFallbackAllowed } from '@/lib/demoState';
import { permissionDenied } from '@/lib/services/permissionGate';
import type { Lead } from '@/types/lead';
import { recordGrowthAcquisitionEvent } from '@/lib/analytics/growthAcquisitionEvents';
import { findUniqueProspectMatch } from '@/lib/services/prospectIdentity';
import { supabaseAdmin } from '@/lib/supabase/admin';

const NOT_CONFIGURED_RESPONSE = {
  error: 'قاعدة البيانات غير مُهيّأة على هذا النشر — تعذّر تنفيذ الطلب',
  code: 'NOT_CONFIGURED',
} as const;

let demoLeads = [
  {
    id: 1,
    name: 'منى خالد',
    email: 'mona@example.com',
    phone: '+966500000001',
    source: 'موقع الويب',
    status: 'جديد',
  },
  {
    id: 2,
    name: 'خالد سعيد',
    email: 'khaled@example.com',
    phone: '+966500000002',
    source: 'الهاتف',
    status: 'قيد المتابعة',
  },
];
let nextLeadId = demoLeads.length + 1;

// ─── Public landing-page lead schema (strict) ───
// Public contact requests keep accepting the previous client identifier during rollout.
// clinic_id is NOT accepted here — it is always forced to null server-side.
const publicLeadSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200, 'Name is too long'),
  email: z.union([
    z.string().trim().email('A valid email is required').max(254, 'Email is too long'),
    z.literal(''),
  ]).optional().default(''),
  phone: z.string().trim().min(6, 'Phone is required').max(30, 'Phone is too long'),
  source: z.enum(['landing_page_contact', 'landing_page_founding_offer']),
  request_id: z.string().trim().min(8).max(100).optional(),
  metadata: z.object({
    market_country: z.enum(['PS', 'JO', 'SA', 'AE', 'KW', 'QA', 'BH', 'OM', 'other']).optional(),
    market_city: z.string().trim().max(100).optional().default(''),
    need: z.enum(['ai_reception', 'online_booking', 'clinic_management', 'imaging_workflow', 'other']).optional(),
    attribution: z.record(z.string(), z.string().max(100)).optional().default({}),
  }).strict().optional().default({}),
});

const clinicLeadSchema = z.object({
  clinic_id: z.string().uuid(),
  name: z.string().trim().min(1).max(200),
  email: z.string().max(254),
  phone: z.string().max(30),
  source: z.string().max(200),
  status: z.string().max(50),
});

type PublicLeadInput = {
  name: string;
  email: string;
  phone: string;
  source: 'landing_page_contact';
  request_id?: string;
  metadata: {
    market_country?: string;
    market_city: string;
    need?: string;
    attribution: Record<string, string>;
  };
};

export async function GET(request: NextRequest) {
  const config = getSupabaseEnvConfig();

  if (!config.isConfigured) {
    if (demoFallbackAllowed()) return NextResponse.json(demoLeads);
    return NextResponse.json(NOT_CONFIGURED_RESPONSE, { status: 503 });
  }

  try {
    const clinicId = new URL(request.url).searchParams.get('clinic_id');
    if (!clinicId) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });
    const permission = await permissionDenied(request, clinicId, 'view_leads');
    if (permission) return permission;
    const data = await getLeads(clinicId);
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const config = getSupabaseEnvConfig();

  if (!config.isConfigured) {
    if (!demoFallbackAllowed()) {
      return NextResponse.json(NOT_CONFIGURED_RESPONSE, { status: 503 });
    }

    const body = await request.json();
    const nextLead = { id: nextLeadId++, ...body };
    demoLeads = [nextLead, ...demoLeads];
    return NextResponse.json(nextLead);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  // ─── Public landing-page lead path ───
  // Validate contact requests strictly
  // and insert via the server-side service-role path (clinic_id forced NULL).
  if (
    body &&
    typeof body === 'object' &&
    'source' in body &&
    (body.source === 'landing_page_contact' || body.source === 'landing_page_founding_offer')
  ) {
    const parsed = publicLeadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid lead payload', details: parsed.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    try {
      const { attribution: rawAttribution, ...leadMetadata } = parsed.data.metadata;
      const attribution = Object.fromEntries(
        Object.entries(rawAttribution).filter(([key]) =>
          ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', 'gclid', 'gbraid', 'wbraid', 'source'].includes(key)
        )
      );
      const requestKey = parsed.data.request_id?.trim() || null;
      if (requestKey) {
        const { data: existingLeads, error: lookupError } = await supabaseAdmin
          .from('leads')
          .select('id, name, email, phone, source, status, metadata')
          .limit(1000);
        if (!lookupError) {
          const existing = (existingLeads ?? []).find((row) => {
            const metadata = row.metadata && typeof row.metadata === 'object'
              ? row.metadata as Record<string, unknown>
              : {};
            return metadata.request_key === requestKey;
          });
          if (existing) {
            return NextResponse.json(
              { id: existing.id, name: existing.name, email: existing.email, phone: existing.phone, source: existing.source, status: existing.status, idempotent: true },
              { status: 200 },
            );
          }
        }
      }

      const prospectMatch = await findUniqueProspectMatch({
        email: parsed.data.email,
        phone: parsed.data.phone,
      });
      const leadMetadataWithIdentity = {
        ...leadMetadata,
        attribution,
        ...(requestKey ? { request_key: requestKey } : {}),
        ...(prospectMatch
          ? {
              prospect_id: prospectMatch.prospect.id,
              prospect_match_method: prospectMatch.method,
              prospect_matched_at: new Date().toISOString(),
            }
          : {}),
      };

      const lead = await createPublicLead({
        ...parsed.data,
        source: 'landing_page_contact',
        metadata: leadMetadataWithIdentity,
        marketing_attribution: Object.fromEntries(
          Object.entries(attribution).filter(([, value]) => typeof value === 'string'),
        ),
      } as PublicLeadInput);

      if (prospectMatch) {
        const { data: prospect, error: prospectError } = await supabaseAdmin
          .from('prospects')
          .select('id, status, metadata')
          .eq('id', prospectMatch.prospect.id)
          .maybeSingle();
        if (!prospectError && prospect) {
          const metadata = prospect.metadata && typeof prospect.metadata === 'object'
            ? { ...prospect.metadata as Record<string, unknown> }
            : {};
          await supabaseAdmin
            .from('prospects')
            .update({
              metadata: {
                ...metadata,
                latest_lead_id: lead.id,
                latest_lead_at: new Date().toISOString(),
                ...(metadata.first_touch_source ? {} : { first_touch_source: attribution.source ?? 'landing_page' }),
              },
            })
            .eq('id', prospect.id);
        }
      }

      await recordGrowthAcquisitionEvent({
        type: 'lead_request',
        sourceKey: `lead_request:${lead.id}`,
        country: leadMetadata.market_country,
        prospectId: prospectMatch?.prospect.id,
        source: attribution.source,
        utmSource: attribution.utm_source,
        utmCampaign: attribution.utm_campaign,
        utmContent: attribution.utm_content,
      });
      // Never return internal DB fields to the public client.
      return NextResponse.json(
        { id: lead.id, name: lead.name, email: lead.email, phone: lead.phone, source: lead.source, status: lead.status },
        { status: 201 }
      );
    } catch (error) {
      return NextResponse.json({ error: 'Unable to save your request. Please try again.' }, { status: 500 });
    }
  }

  // ─── Authenticated clinic-member lead path (RLS-enforced) ───
  try {
    const parsed = clinicLeadSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: 'Invalid lead payload' }, { status: 400 });
    const permission = await permissionDenied(request, parsed.data.clinic_id, 'manage_leads');
    if (permission) return permission;
    const leadData: Omit<Lead, 'id'> = {
      clinic_id: parsed.data.clinic_id!,
      name: parsed.data.name!,
      email: parsed.data.email!,
      phone: parsed.data.phone!,
      source: parsed.data.source!,
      status: parsed.data.status!,
    };
    const lead = await createLead(leadData);
    return NextResponse.json(lead);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
  }
}