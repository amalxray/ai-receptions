/**
 * Platform /ask content admin — thin CRUD over the platform_* tables.
 * Every route that uses this is guarded by requirePlatformAdmin first.
 * Validation lives per-route (Zod); this helper keeps the DB access uniform.
 */
import { supabaseAdmin } from '@/lib/supabase/admin';

export async function listRows(table: string, order = 'created_at'): Promise<unknown[]> {
  const { data, error } = await supabaseAdmin.from(table).select('*').order(order, { ascending: false }).limit(200);
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getRow(table: string, id: string): Promise<unknown | null> {
  const { data, error } = await supabaseAdmin.from(table).select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ?? null;
}

export async function createRow(table: string, payload: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabaseAdmin.from(table).insert(payload).select().single();
  if (error) throw new Error(error.message);
  return data;
}

export class PlatformArticleSlugConflictError extends Error {
  readonly articleId?: string;

  constructor(message = 'ARTICLE_SLUG_CONFLICT', articleId?: string) {
    super(message);
    this.name = 'PlatformArticleSlugConflictError';
    this.articleId = articleId;
  }
}

function isUniqueViolation(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === '23505' || /duplicate key|unique constraint/i.test(error?.message ?? '');
}

function isSameArticleRetry(
  existing: Record<string, unknown>,
  payload: Record<string, unknown>,
): boolean {
  const parsePrompt = (value: unknown): Record<string, unknown> | null => {
    if (typeof value !== 'string') return null;
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : null;
    } catch {
      return null;
    }
  };
  const existingPrompt = parsePrompt(existing.generation_prompt);
  const nextPrompt = parsePrompt(payload.generation_prompt);
  if (
    typeof existingPrompt?.request_key === 'string'
    && existingPrompt.request_key === nextPrompt?.request_key
  ) return true;

  return existing.title === payload.title
    && existing.content === payload.content
    && (existing.status ?? 'draft') === (payload.status ?? 'draft');
}

async function getArticleBySlug(slug: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await supabaseAdmin
    .from('platform_articles')
    .select('*')
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as Record<string, unknown> | null;
}

/** Create-or-return the same article; never overwrite a different article at a unique slug. */
export async function createPlatformArticle(payload: Record<string, unknown>): Promise<{ article: unknown; created: boolean }> {
  const slug = typeof payload.slug === 'string' ? payload.slug : '';
  if (!slug) throw new Error('ARTICLE_SLUG_REQUIRED');

  const existing = await getArticleBySlug(slug);
  if (existing) {
    if (isSameArticleRetry(existing, payload)) return { article: existing, created: false };
    throw new PlatformArticleSlugConflictError(undefined, typeof existing.id === 'string' ? existing.id : undefined);
  }

  const { data, error } = await supabaseAdmin.from('platform_articles').insert(payload).select('*').single();
  if (!error) return { article: data, created: true };
  if (!isUniqueViolation(error)) throw new Error(error.message);

  // A concurrent request may win between the lookup and INSERT. Re-read the
  // slug and treat only an identical retry as success; preserve all other rows.
  const racedArticle = await getArticleBySlug(slug);
  if (racedArticle && isSameArticleRetry(racedArticle, payload)) {
    return { article: racedArticle, created: false };
  }
  throw new PlatformArticleSlugConflictError(undefined, typeof racedArticle?.id === 'string' ? racedArticle.id : undefined);
}

/** Update an article without allowing its slug to collide with another row. */
export async function updatePlatformArticle(
  id: string,
  payload: Record<string, unknown>,
): Promise<unknown> {
  if (typeof payload.slug === 'string' && payload.slug) {
    const existing = await getArticleBySlug(payload.slug);
    if (existing && existing.id !== id) {
      throw new PlatformArticleSlugConflictError(undefined, typeof existing.id === 'string' ? existing.id : undefined);
    }
  }
  const { data, error } = await supabaseAdmin.from('platform_articles').update(payload).eq('id', id).select().single();
  if (error && isUniqueViolation(error)) throw new PlatformArticleSlugConflictError();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateRow(table: string, id: string, payload: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabaseAdmin.from(table).update(payload).eq('id', id).select().single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteRow(table: string, id: string): Promise<void> {
  const { error } = await supabaseAdmin.from(table).delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** Simple Arabic-safe slugify (platform article slugs). */
export function slugify(input: string): string {
  const latin = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0640-\u06FF]/g, (m) => ''); // strip Arabic letters for ASCII slug
  const fallback = latin.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  if (fallback.length >= 3) return fallback;
  // Arabic-only title → transliterate-free: use unicode hash suffix
  return `article-${(input.length + input.charCodeAt(0)).toString().padStart(4, '0')}`;
}
