import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getActivationRetentionSummary } from '@/lib/services/activationRetention';
import { logEvent } from '@/lib/server/logging';

export const dynamic = 'force-dynamic';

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

  return NextResponse.json({
    data: {
      opportunities: data ?? [],
      visibility_checks: checks ?? [],
      acquisition_runs: runs ?? [],
      activation_retention: activationRetention,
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
