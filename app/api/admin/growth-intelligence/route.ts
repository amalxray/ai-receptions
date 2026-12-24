import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getActivationRetentionSummary } from '@/lib/services/activationRetention';
import { logEvent } from '@/lib/server/logging';

export const dynamic = 'force-dynamic';

const AMAL_X_RAY_CENTER_CLINIC_ID = '14f6ad3a-f9bf-4108-a809-7e96ad3e2bf5';

const opportunitySchema = z.object({
  country: z.string().trim().min(2).max(80),
  language: z.enum(['ar', 'en', 'mixed']),
  audience_type: z.enum(['clinic_owner', 'doctor', 'facility_manager', 'patient', 'other']),
  query: z.string().trim().min(3).max(500),
  intent: z.string().trim().min(3).max(500),
  purchase_intent_score: z.number().int().min(0).max(100),
  platform: z.enum(['google', 'bing', 'chatgpt', 'gemini', 'google_maps', 'manual']),
  source_url: z.string().url().nullable().optional(),
  competitors: z.array(z.string()).default([]),
  dentairec_page: z.string().trim().nullable().optional(),
  visibility_gap: z.string().trim().nullable().optional(),
  conversion_action: z.string().trim().nullable().optional(),
  confidence: z.enum(['low', 'medium', 'high']).default('medium'),
  evidence_status: z.enum(['verified', 'partial', 'theoretical', 'needs_verification']).default('needs_verification'),
  evidence_summary: z.string().trim().nullable().optional(),
  discovered_at: z.string().datetime().optional(),
  last_verified_at: z.string().datetime().nullable().optional(),
});

export async function GET(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });

  const { data, error } = await supabaseAdmin
    .from('growth_search_opportunities')
    .select('*')
    .order('purchase_intent_score', { ascending: false })
    .limit(500);
  if (error) return NextResponse.json({ error: 'GROWTH_INTELLIGENCE_UNAVAILABLE', detail: error.message }, { status: 503 });

  const { data: checks } = await supabaseAdmin
    .from('growth_visibility_checks')
    .select('*')
    .order('checked_at', { ascending: false })
    .limit(500);
  const { data: runs } = await supabaseAdmin
    .from('growth_acquisition_runs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);

  let activationRetention = null;
  try {
    activationRetention = await getActivationRetentionSummary();
  } catch (error) {
    logEvent('activation_retention_read_failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    }, 'warn');
  }

  const [{ data: prospects }, { data: publicLeads }, { data: acquisitionEvents }] = await Promise.all([
    supabaseAdmin
      .from('prospects')
      .select('id, status, metadata'),
    supabaseAdmin
      .from('leads')
      .select('id, status, clinic_id, metadata'),
    supabaseAdmin
      .from('growth_acquisition_events')
      .select('event_type, prospect_id, source, utm_source, utm_campaign, utm_content, metadata')
      .limit(1000),
  ]);

  const prospectRows = prospects ?? [];
  const linkedProspects = prospectRows.filter((prospect) =>
    typeof prospect.metadata === 'object'
    && prospect.metadata !== null
    && typeof (prospect.metadata as Record<string, unknown>).clinic_id === 'string'
    && (prospect.metadata as Record<string, unknown>).clinic_id !== AMAL_X_RAY_CENTER_CLINIC_ID,
  ).length;
  const acquisitionRows = acquisitionEvents ?? [];
  const prospectStageEvents = acquisitionRows.filter((event) =>
    event.event_type === 'registration_completed'
    || event.event_type === 'trial_started'
    || event.event_type === 'paid_subscription',
  );
  const linkedProspectStageEvents = prospectStageEvents.filter((event) =>
    typeof event.prospect_id === 'string',
  );
  const prospectAcquisitionPath = {
    registrations: prospectStageEvents.filter((event) =>
      event.event_type === 'registration_completed' && typeof event.prospect_id === 'string',
    ).length,
    trials: prospectStageEvents.filter((event) =>
      event.event_type === 'trial_started' && typeof event.prospect_id === 'string',
    ).length,
    paid_subscriptions: prospectStageEvents.filter((event) =>
      event.event_type === 'paid_subscription' && typeof event.prospect_id === 'string',
    ).length,
    event_history_coverage: prospectStageEvents.length === 0
      ? 'missing'
      : linkedProspectStageEvents.length === prospectStageEvents.length
        ? 'recorded'
        : 'partial',
  };
  const prospectFunnel = {
    total: prospectRows.length,
    qualified: prospectRows.filter((prospect) =>
      prospect.status === 'replied' || prospect.status === 'meeting',
    ).length,
    contacted: prospectRows.filter((prospect) =>
      prospect.status === 'contacted' || prospect.status === 'replied' || prospect.status === 'meeting',
    ).length,
    linked_to_clinic: linkedProspects,
    converted: prospectRows.filter((prospect) => {
      if (prospect.status !== 'converted') return false;
      const metadata = typeof prospect.metadata === 'object' && prospect.metadata !== null
        ? prospect.metadata as Record<string, unknown>
        : {};
      return metadata.clinic_id !== AMAL_X_RAY_CENTER_CLINIC_ID;
    }).length,
    leads: (publicLeads ?? []).length,
    lead_requests_with_prospect_match: (publicLeads ?? []).filter((lead) =>
      typeof lead.metadata === 'object'
      && lead.metadata !== null
      && typeof (lead.metadata as Record<string, unknown>).prospect_id === 'string'
      && !prospectRows.some((prospect) => {
        if (prospect.id !== (lead.metadata as Record<string, unknown>).prospect_id) return false;
        const metadata = typeof prospect.metadata === 'object' && prospect.metadata !== null
          ? prospect.metadata as Record<string, unknown>
          : {};
        return metadata.clinic_id === AMAL_X_RAY_CENTER_CLINIC_ID;
      }),
    ).length,
    lifecycle_events: acquisitionRows.filter((event) =>
      typeof event.metadata === 'object'
      && event.metadata !== null
      && typeof (event.metadata as Record<string, unknown>).stage === 'string',
    ).length,
  };

  return NextResponse.json({
    data: {
      opportunities: data ?? [],
      visibility_checks: checks ?? [],
      acquisition_runs: runs ?? [],
      activation_retention: activationRetention,
      prospect_funnel: prospectFunnel,
      prospect_acquisition_path: prospectAcquisitionPath,
    },
  });
}

export async function POST(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
  }

  const rows = Array.isArray(body) ? body : body && typeof body === 'object' && 'opportunities' in body
    ? (body as { opportunities: unknown }).opportunities
    : null;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 500) {
    return NextResponse.json({ error: 'INVALID_OPPORTUNITY_BATCH' }, { status: 400 });
  }

  let inserted = 0;
  const errors: Array<{ row: number; reason: string }> = [];
  for (let index = 0; index < rows.length; index += 1) {
    const parsed = opportunitySchema.safeParse(rows[index]);
    if (!parsed.success) {
      errors.push({ row: index + 1, reason: parsed.error.issues[0]?.message ?? 'Invalid row' });
      continue;
    }
    const payload = parsed.data;
    const { error } = await supabaseAdmin
      .from('growth_search_opportunities')
      .insert({
        ...payload,
        competitors: payload.competitors,
      });
    if (error) errors.push({ row: index + 1, reason: error.message });
    else inserted += 1;
  }

  return NextResponse.json({ data: { inserted, skipped: errors.length, errors } });
}
