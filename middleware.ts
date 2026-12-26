import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getSupabaseCoreConfig } from '@/lib/supabase/config';
import { supabaseCookieOptions } from '@/lib/supabase/cookieOptions';
import {
  clinicSpaceUrl,
  normalizeHostname,
  tenantRedirect,
  tenantSlugFromHostname,
  tenantPathRewrite,
  TENANT_ROOT_DOMAIN,
} from '@/lib/vercel/domains';
import { tenantSlugExists } from '@/lib/vercel/tenantLookup';
import { isSubdomainIn, readVercelProjectDomainNames } from '@/lib/vercel/subdomainReadiness';
import { isLegacyDashboardModulePath } from '@/lib/services/dashboardPaths';

/**
 * SUPABASE SSR SESSION REFRESH + TENANT SUBDOMAIN ROUTING — middleware.
 *
 * Responsibilities (STRICT scope):
 *   - Redirect LEGACY public URLs to the canonical tenant subdomain (301):
 *       www.dentairec.com/hala-clinic → hala-clinic.dentairec.com
 *       www.hala-clinic.dentairec.com/… → hala-clinic.dentairec.com/…
 *     The apex-path form is only redirected when the slug really is a live tenant
 *     (`tenantSlugExists`) AND that tenant's host is registered on the Vercel
 *     project (Vercel-authoritative readiness, cached 60s) — a permanent redirect
 *     for a typo would be cached by browsers/crawlers forever, and a redirect to
 *     an unprovisioned host lands on a failed TLS handshake. Platform routes,
 *     crawler files and deep links are never touched (reserved-slug rules in
 *     `lib/vercel/domains`).
 *   - Refresh the Supabase auth cookies on EVERY request (rotate refresh token,
 *     keep `getUser()` coherent for Server Components / Route Handlers).
 *   - Rewrite tenant subdomains to their public space path:
 *     hala-clinic.dentairec.com → /hala-clinic (the canonical tenant space).
 *     ONLY the tenant root is rewritten. Every other path on a tenant host keeps
 *     its own meaning (platform router): the clinic page's relative booking CTA
 *     `/book?slug=…`, `/discover`, crawler files, etc. Prefixing those with the
 *     slug pointed at routes that do not exist and 404'd real patient journeys.
 *   - NEVER performs authorization. Tenant + membership authorization stays in
 *     `resolveTenantAccess()` (dashboard layout) and `authorizeClinicRequest()`
 *     (API routes). The subdomain rewrite grants nothing: it only maps a host to
 *     the SAME public page that already exists on the canonical domain, and the
 *     slug must be a valid, non-reserved tenant label.
 *
 * The `matcher` below excludes static assets so they are never processed.
 */
/**
 * Host used for tenant detection. Behind Vercel the public host is in
 * `x-forwarded-host`; `host` is the fallback for local/self-hosted runs.
 */
function hostHeader(request: NextRequest): string {
  return request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '';
}

function preserveResponseCookies(source: NextResponse, destination: NextResponse): NextResponse {
  source.cookies.getAll().forEach((cookie) => destination.cookies.set(cookie));
  return destination;
}

/**
 * Builds the rewrite target for a tenant host, or null when the request must
 * keep its own path (platform surfaces, public pages, crawler/static files, or
 * nothing to rewrite).
 *
 * NOTE: only the tenant ROOT maps to the tenant space. Non-root paths are left
 * untouched so platform routes keep working on tenant hosts — the clinic space
 * links to the relative booking CTA `/book?slug=…`, which must reach the
 * booking page instead of a non-existent `/{slug}/book` (404).
 * The rule lives in `lib/vercel/domains.ts` (`tenantPathRewrite`) so it stays
 * unit-tested next to the rest of the host/slug contract.
 */
function tenantRewrite(request: NextRequest, slug: string): URL | null {
  const target = tenantPathRewrite(slug, request.nextUrl.pathname);
  if (!target) return null;
  const url = request.nextUrl.clone();
  url.pathname = target;
  return url;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // The public fallback file shadows an App Router route at the same path.
  // Rewrite the public URL to the dynamic handler before filesystem routing.
  if (pathname === '/llms.txt') {
    const url = request.nextUrl.clone();
    url.pathname = '/llms-dynamic';
    return NextResponse.rewrite(url);
  }

  const hostname = normalizeHostname(hostHeader(request).split(',')[0] ?? '');
  const isPlatformSubdomain =
    hostname.endsWith(`.${TENANT_ROOT_DOMAIN}`) &&
    hostname !== `www.${TENANT_ROOT_DOMAIN}`;

  if (pathname.startsWith('/admin') && isPlatformSubdomain) {
    return NextResponse.redirect('https://www.dentairec.com/admin');
  }

  const { supabaseUrl, anonKey } = getSupabaseCoreConfig();
  const host = hostHeader(request);

  // --- Canonical migration: legacy URLs 301 to the tenant subdomain ---------
  // www.<slug>.<root>/… → <slug>.<root>/…   (host-level; the slug is already a
  //                                          live resolved host — no lookup)
  // <root>/<slug>       → <slug>.<root>     (only when the tenant exists)
  const redirect = tenantRedirect(host, pathname);
  if (redirect?.kind === 'host') {
    return NextResponse.redirect(
      new URL(`https://${redirect.host}${pathname}${request.nextUrl.search}`),
      301
    );
  }
  if (redirect?.kind === 'apex-path') {
    // A 301 is issued only when BOTH conditions hold:
    //   1. the slug really is a live tenant (`tenantSlugExists`) — a permanent
    //      redirect for a typo is cached by browsers/crawlers essentially
    //      forever and cannot be revoked;
    //   2. that tenant's host is actually REGISTERED on the Vercel project
    //      (Vercel-authoritative, cached 60s). Provisioning is best-effort, so a
    //      live slug can exist with no host — redirecting there sent patients,
    //      printed QR codes and crawlers to a host whose TLS handshake aborts
    //      (4 of 6 live tenants were affected before this check).
    // Both lookups run in parallel; "unknown" (Vercel unreadable) counts as
    // not-ready, so the request falls through to normal routing instead of
    // trading a working page for a broken URL.
    const [exists, registeredHosts] = await Promise.all([
      tenantSlugExists(redirect.slug, request.nextUrl.origin),
      readVercelProjectDomainNames(),
    ]);
    if (exists && isSubdomainIn(registeredHosts, redirect.slug)) {
      // Query string is preserved (utm/analytics continuity on old links).
      return NextResponse.redirect(
        new URL(`${clinicSpaceUrl(redirect.slug)}${request.nextUrl.search}`),
        301
      );
    }
  }

  // --- Tenant subdomain routing (pure host math; no DB, no authorization) ---
  const tenantSlug = tenantSlugFromHostname(host);
  const rewrite = tenantSlug ? tenantRewrite(request, tenantSlug) : null;
  const dashboardPathMatch = pathname.match(/^\/dashboard\/([^/]+)(?:\/|$)/);
  const forwardedHeaders = new Headers(request.headers);
  if (pathname === '/en' || pathname.startsWith('/en/')) {
    forwardedHeaders.set('x-dentairec-locale', 'en');
  }
  if (dashboardPathMatch) {
    forwardedHeaders.set('x-dashboard-clinic-slug', dashboardPathMatch[1]);
  }
  const buildResponse = () =>
    rewrite
      ? NextResponse.rewrite(rewrite, { request: { headers: forwardedHeaders } })
      : NextResponse.next({ request: { headers: forwardedHeaders } });

  let response = buildResponse();

  // Demo mode (no env): pass through untouched.
  if (!supabaseUrl || !anonKey) {
    return response;
  }

  // Public chat, availability, and ask routes use their own clinic-scoped
  // authorization/data checks. They do not rely on a Supabase browser session,
  // so avoid a network round trip to Auth on every public AI request.
  if (pathname.startsWith('/api/public/')) {
    return response;
  }

  const supabase = createServerClient(supabaseUrl, anonKey, {
    cookieOptions: supabaseCookieOptions,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        // Rebuild the SAME kind of response (rewrite or next) so a tenant
        // rewrite is not silently dropped when cookies are refreshed.
        response = buildResponse();
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, { ...options, ...supabaseCookieOptions })
        );
      },
    },
  });

  // IMPORTANT: do not run anything between client creation and getUser() — this
  // both refreshes the session and protects against CSRF in the cookie flow.
  // Errors here simply mean "no/session refresh not possible".
  let userId: string | null = null;
  try {
    const { data } = await supabase.auth.getUser();
    userId = data.user?.id ?? null;
  } catch {
    // No session → treated as unauthenticated below.
  }
  const authed = Boolean(userId);

  const isPortalPath = pathname === '/portal' || pathname.startsWith('/portal/');
  const isPortalAuthPath =
    pathname === '/portal/login' || pathname.startsWith('/portal/auth/');
  if (isPortalPath && !isPortalAuthPath && !authed) {
    return preserveResponseCookies(
      response,
      NextResponse.redirect(new URL('/portal/login?error=session_expired', request.url))
    );
  }

  // Clinic dashboard routes carry their tenant in `/dashboard/{slug}/...`.
  // Keep the legacy flat-module redirects and tenant picker outside this check.
  const dashboardSegments = pathname.split('/').filter(Boolean);
  const dashboardToken = dashboardSegments[1];
  const isLegacyDashboardPath =
    (dashboardSegments.length === 2 && dashboardToken === 'tenants') ||
    isLegacyDashboardModulePath(pathname);
  const isClinicDashboardPath =
    dashboardSegments[0] === 'dashboard' &&
    dashboardSegments.length >= 2 &&
    !isLegacyDashboardPath;
  const isDashboardEntryPath = pathname === '/dashboard';

  // Guard legacy paths too: their page-level compatibility redirects can race
  // with the shared client auth guard after the dashboard shell starts streaming.
  if ((isClinicDashboardPath || isDashboardEntryPath || isLegacyDashboardPath) && !userId) {
    const next = `${pathname}${request.nextUrl.search}`;
    return NextResponse.redirect(
      new URL(`/login?next=${encodeURIComponent(next)}`, request.url)
    );
  }

  if (isClinicDashboardPath && userId) {
    let clinicToken: string;
    try {
      clinicToken = decodeURIComponent(dashboardToken).toLowerCase();
    } catch {
      return new NextResponse(null, { status: 404 });
    }

    const { data: memberships, error: membershipError } = await supabase
      .from('clinic_users')
      .select('clinic_id, clinic:clinics(slug)')
      .eq('user_id', userId)
      .is('deleted_at', null);

    if (membershipError) {
      return NextResponse.json({ error: 'Unable to verify clinic membership' }, { status: 503 });
    }

    const belongsToClinic = (memberships ?? []).some((membership) => {
      const clinic = Array.isArray(membership.clinic) ? membership.clinic[0] : membership.clinic;
      return (
        membership.clinic_id.toLowerCase() === clinicToken ||
        clinic?.slug?.toLowerCase() === clinicToken
      );
    });

    if (!belongsToClinic) {
      return new NextResponse(null, { status: 404 });
    }
  }

  // Admin page guard: /admin/* requires a session (the admin LAYOUT then
  // re-verifies the platform_admins row server-side before rendering).
  if (pathname.startsWith('/admin') && !pathname.startsWith('/admin/login')) {
    if (!authed) {
      return preserveResponseCookies(
        response,
        NextResponse.redirect(new URL('/login?next=/admin', request.url))
      );
    }
  }
  // Admin API guard: /api/admin/* without a session → 401 (Never redirect an API).
  if (pathname.startsWith('/api/admin')) {
    if (!authed) {
      return preserveResponseCookies(
        response,
        NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      );
    }
  }

  return response;
}

export const config = {
  matcher: [
    // Run on everything except static assets and image optimization.
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map)$).*)',
  ],
};
