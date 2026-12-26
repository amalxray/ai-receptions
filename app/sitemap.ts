import type { MetadataRoute } from 'next';
import { getAppBaseUrl } from '@/lib/communications/links';
import { clinicSpaceUrl } from '@/lib/vercel/domains';
import { isSubdomainIn, readVercelProjectDomainNames } from '@/lib/vercel/subdomainReadiness';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getPublicProfileSeoEntries } from '@/lib/services/doctorPublicProfile';
import { getActivitySpaceEntries } from '@/lib/services/activityPublicSpace';
import { BUYER_INTENT_SOLUTIONS } from '@/lib/marketing/buyerIntentSolutions';

/**
 * PP-8C / Digital Healthcare Space — sitemap.xml.
 *
 * Contains ONLY indexable public surfaces:
 *   - landing page and buyer-intent solution pages
 *   - doctor public profiles (visibility = indexable, PP-8B) — PATH-based `/d/{slug}`
 *   - activity public spaces on their canonical tenant subdomain
 *     (`https://{slug}.dentairec.com`) that are explicitly discovery-opted-in
 *     (Phase C generalization — clinic / imaging / dental lab). Subscription
 *     access is enforced by booking/chat APIs, not public-profile visibility.
 *
 * Legacy `/c/{slug}` is deliberately NOT listed (it is noindex + canonical to
 * the tenant subdomain since Phase E), and neither is the legacy apex path
 * `/{slug}` (it now 301-redirects to the subdomain). Private/noindex surfaces
 * never appear (AC-8).
 */
export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = getAppBaseUrl();

  const entries: MetadataRoute.Sitemap = [
    { url: `${base}/`, changeFrequency: 'weekly', priority: 1 },
    { url: `${base}/saudi`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/book`, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${base}/discover`, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${base}/solutions`, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${base}/pricing`, changeFrequency: 'monthly', priority: 0.8 },
  ];
  entries.push(
    { url: `${base}/en`, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${base}/en/solutions`, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${base}/en/solutions/after-hours-reception`, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${base}/en/pricing`, changeFrequency: 'monthly', priority: 0.8 },
  );
  for (const solution of BUYER_INTENT_SOLUTIONS) {
    entries.push({
      url: `${base}/solutions/${solution.slug}`,
      changeFrequency: 'monthly',
      priority: 0.7,
    });
  }

  // /ask public surfaces (Digital Care Assistant)
  const askBase = `${base}/ask`;
  entries.push({ url: askBase, changeFrequency: 'daily', priority: 1 });
  for (const p of ['/articles', '/stories', '/tips', '/faq', '/about', '/contact']) {
    entries.push({ url: `${askBase}${p}`, changeFrequency: 'weekly', priority: 0.7 });
  }
  entries.push({ url: `${base}/privacy`, changeFrequency: 'weekly', priority: 0.7 });
  entries.push({ url: `${base}/terms`, changeFrequency: 'weekly', priority: 0.7 });

  // Published /ask articles
  try {
    const { data: askArticles } = await supabaseAdmin
      .from('platform_articles')
      .select('slug, updated_at, published_at')
      .eq('status', 'published')
      .lte('published_at', new Date().toISOString())
      .not('slug', 'is', null)
      .order('published_at', { ascending: false });
    for (const a of askArticles ?? []) {
      if (!a.slug) continue;
      entries.push({
        url: `${askBase}/article/${encodeURIComponent(a.slug)}`,
        lastModified: a.updated_at ?? a.published_at ?? undefined,
        changeFrequency: 'monthly',
        priority: 0.6,
      });
    }
  } catch {
    // ask articles are best-effort for the sitemap
  }

  for (const entry of await getPublicProfileSeoEntries()) {
    entries.push({
      url: `${base}/d/${encodeURIComponent(entry.slug)}`,
      lastModified: entry.lastModified ?? undefined,
      changeFrequency: 'monthly',
      priority: 0.8,
    });
  }

  // Activity spaces are listed ONLY on their canonical tenant subdomain, and
  // only when the owner opted in to public discovery and the host is registered
  // on the Vercel project (P1): a
  // subdomain that cannot complete a TLS handshake must never be advertised to
  // a crawler, and the legacy apex path 301-redirects there (so it cannot be
  // listed either). An un-provisioned tenant is simply absent until its host is
  // ready, and ONE listing answers every slug.
  const spaces = await getActivitySpaceEntries({ includeArticles: true });
  const registeredHosts = await readVercelProjectDomainNames();
  for (const space of spaces) {
    if (!isSubdomainIn(registeredHosts, space.slug)) continue;
    const spaceUrl = clinicSpaceUrl(space.slug);
    entries.push({
      url: spaceUrl,
      changeFrequency: 'monthly',
      priority: 0.8,
    });
    // Phase 5 — public reviews page per active clinic.
    entries.push({
      url: `${spaceUrl}/reviews`,
      changeFrequency: 'weekly',
      priority: 0.7,
    });
    for (const article of space.articles ?? []) {
      if (!article.title.trim() || !article.content?.trim()) continue;
      entries.push({
        url: `${spaceUrl}/articles/${encodeURIComponent(article.id)}`,
        ...(article.published_at ? { lastModified: article.published_at } : {}),
        changeFrequency: 'monthly',
        priority: 0.6,
      });
    }
  }

  return entries;
}
