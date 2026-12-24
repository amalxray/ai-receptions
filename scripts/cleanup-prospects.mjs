import nextEnv from '@next/env';
import { createClient } from '@supabase/supabase-js';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { loadEnvConfig } = nextEnv;
const PAGE_SIZE = 500;
const ARCHIVE_BATCH_SIZE = 100;
const FOURSQUARE_DENTAL_CATEGORY_ID = '4bf58dd8d48988d178941735';
const DENTAL_PATTERN = /dentist|dental|dentaire|orthodont|endodont|periodont|أسنان|اسنان/i;
const NON_DENTAL_PATTERN = /ophthalm|\beye\b|عين|عيون|dermatolog|جلدية|gyne|نساء|neurolog|أعصاب|urolog|مسالك|\bENT\b|أنف|أذن|fertility|إخصاب|physio|علاج\s+طبيعي|pharm|صيدلية/i;
const DENTAL_CATEGORIES = new Set([
  'healthcare.dentist',
  'dentist',
  'dental',
  'dentaire',
  'amenity=dentist',
  'healthcare=dentist',
  'healthcare:speciality=dentistry',
  FOURSQUARE_DENTAL_CATEGORY_ID,
]);

function metadataFor(prospect) {
  return prospect && typeof prospect.metadata === 'object' && prospect.metadata !== null
    ? prospect.metadata
    : {};
}

function categoryEvidence(prospect) {
  const metadata = metadataFor(prospect);
  const categories = Array.isArray(metadata.categories)
    ? metadata.categories.filter((category) => typeof category === 'string')
    : [];
  const tags = metadata.tags && typeof metadata.tags === 'object' ? metadata.tags : {};
  const tagValues = Object.entries(tags)
    .filter((entry) => typeof entry[1] === 'string')
    .map(([key, value]) => `${key}=${value}`);
  return [...categories, ...tagValues];
}

function isDentalCategory(category) {
  const normalized = category.trim().toLowerCase();
  return DENTAL_CATEGORIES.has(normalized)
    || normalized.endsWith(`=${FOURSQUARE_DENTAL_CATEGORY_ID}`)
    || DENTAL_PATTERN.test(normalized);
}

export function classifyProspect(prospect) {
  const name = typeof prospect?.clinic_name === 'string' ? prospect.clinic_name : '';
  const categories = categoryEvidence(prospect);
  const hasDentalEvidence = DENTAL_PATTERN.test(name) || categories.some(isDentalCategory);
  const hasNonDentalEvidence = NON_DENTAL_PATTERN.test(name)
    || categories.some((category) => NON_DENTAL_PATTERN.test(category));

  if (hasDentalEvidence && hasNonDentalEvidence) return 'review';
  if (hasDentalEvidence) return 'dental';
  if (hasNonDentalEvidence) return 'non_dental';
  return 'review';
}

function parseMode(args) {
  const unknown = args.filter((arg) => arg !== '--apply' && arg !== '--dry-run');
  if (unknown.length > 0 || (args.includes('--apply') && args.includes('--dry-run'))) {
    throw new Error('Usage: node scripts/cleanup-prospects.mjs [--dry-run | --apply]');
  }
  return args.includes('--apply') ? 'apply' : 'dry-run';
}

async function fetchAllProspects(client) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client
      .from('prospects')
      .select('id,clinic_name,metadata,status')
      .order('id')
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`Failed to read prospects: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

async function archiveProspects(client, prospects) {
  const byStatus = new Map();
  for (const prospect of prospects) {
    const status = typeof prospect.status === 'string' ? prospect.status : 'new';
    const ids = byStatus.get(status) ?? [];
    ids.push(prospect.id);
    byStatus.set(status, ids);
  }

  let archived = 0;
  for (const [status, ids] of byStatus) {
    for (let offset = 0; offset < ids.length; offset += ARCHIVE_BATCH_SIZE) {
      const batch = ids.slice(offset, offset + ARCHIVE_BATCH_SIZE);
      const { data, error } = await client
        .from('prospects')
        .update({ status: 'archived' })
        .in('id', batch)
        .eq('status', status)
        .select('id');
      if (error) throw new Error(`Failed to archive prospects: ${error.message}`);
      archived += data?.length ?? 0;
    }
  }
  return archived;
}

async function main(args = process.argv.slice(2)) {
  const mode = parseMode(args);
  loadEnvConfig(process.cwd());
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  }

  const client = createClient(url, serviceRoleKey, {
    auth: { persistSession: false },
  });
  const prospects = await fetchAllProspects(client);
  const counts = { dental: 0, non_dental: 0, review: 0 };
  for (const prospect of prospects) counts[classifyProspect(prospect)] += 1;
  const archiveCandidates = prospects.filter((prospect) =>
    prospect.status !== 'archived' && classifyProspect(prospect) === 'non_dental',
  );

  console.log(`Prospects read: ${prospects.length}`);
  console.log(`Dental evidence: ${counts.dental}`);
  console.log(`Clear non-dental (archive candidates): ${archiveCandidates.length}`);
  console.log(`Needs manual review (kept): ${counts.review}`);
  console.log(`Would remain after archival: ${prospects.length - archiveCandidates.length}`);
  if (mode === 'dry-run') {
    console.log('Dry run only; no database rows were changed. Use --apply to archive clear non-dental rows.');
    return;
  }

  const archived = await archiveProspects(client, archiveCandidates);
  console.log(`Archived: ${archived}`);
  console.log(`Not changed (including already archived or concurrently updated): ${prospects.length - archived}`);
}

const directExecution = process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (directExecution) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Prospect cleanup failed.');
    process.exitCode = 1;
  });
}
