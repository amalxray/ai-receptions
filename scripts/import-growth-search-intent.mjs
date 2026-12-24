/**
 * Local-only initial importer for growth_search_opportunities.
 * Requires the growth migration to be applied first; never applies SQL itself.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        value += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      row.push(value);
      value = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(value);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      value = '';
    } else {
      value += char;
    }
  }
  if (value || row.length) {
    row.push(value);
    if (row.some((cell) => cell.trim())) rows.push(row);
  }
  return rows;
}

function audienceType(value) {
  if (value === 'clinic_owner') return 'clinic_owner';
  if (value === 'doctor') return 'doctor';
  if (value === 'facility_manager') return 'facility_manager';
  if (value === 'patient') return 'patient';
  return 'other';
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
const expectedRef = process.env.GROWTH_INTEL_DEVELOPMENT_PROJECT_REF;
const writeEnabled = process.env.ALLOW_GROWTH_INTEL_WRITE === '1';
if (!writeEnabled) {
  console.error('Refusing write: set ALLOW_GROWTH_INTEL_WRITE=1 only for an approved Development project');
  process.exit(1);
}
if (!expectedRef) {
  console.error('Refusing write: set GROWTH_INTEL_DEVELOPMENT_PROJECT_REF to the Development project ref');
  process.exit(1);
}
if (!url || !serviceRole) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}
if (!url.includes(expectedRef)) {
  console.error('Refusing write: NEXT_PUBLIC_SUPABASE_URL does not match GROWTH_INTEL_DEVELOPMENT_PROJECT_REF');
  process.exit(1);
}

const file = path.resolve(process.cwd(), 'runs/search-intent-acquisition.csv');
const text = await fs.readFile(file, 'utf8');
const rows = parseCsv(text.replace(/^\uFEFF/, ''));
const headers = rows.shift() ?? [];
const parsed = rows.map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ''])));

const supabase = createClient(url, serviceRole, { auth: { persistSession: false } });
let inserted = 0;
const skipped = [];

for (let index = 0; index < parsed.length; index += 1) {
  const row = parsed[index];
  const payload = {
    country: row.country,
    language: row.language,
    audience_type: audienceType(row.audience_type),
    query: row.query,
    intent: row.intent,
    purchase_intent_score: Number(row.purchase_intent_score),
    platform: row.platform,
    source_url: row.source_url || null,
    competitors: row.competitors ? row.competitors.split(';').map((item) => item.trim()).filter(Boolean) : [],
    dentairec_page: row.dentairec_page || null,
    visibility_gap: row.visibility_gap || null,
    conversion_action: row.conversion_action || null,
    confidence: row.confidence || 'medium',
    evidence_status: row.evidence_status || 'needs_verification',
    evidence_summary: row.evidence_summary || null,
    last_verified_at: row.last_verified_at ? new Date(`${row.last_verified_at}T12:00:00Z`).toISOString() : null,
  };
  if (!payload.country || !payload.query || !Number.isFinite(payload.purchase_intent_score)) {
    skipped.push({ row: index + 2, reason: 'missing required field' });
    continue;
  }
  const existing = await supabase
    .from('growth_search_opportunities')
    .select('id')
    .eq('country', payload.country)
    .eq('language', payload.language)
    .eq('query', payload.query)
    .eq('platform', payload.platform)
    .maybeSingle();
  if (existing.error) {
    skipped.push({ row: index + 2, reason: existing.error.message });
    continue;
  }
  if (existing.data) continue;
  const { error } = await supabase.from('growth_search_opportunities').insert(payload);
  if (error) skipped.push({ row: index + 2, reason: error.message });
  else inserted += 1;
}

console.log(JSON.stringify({ inserted, skipped }, null, 2));
