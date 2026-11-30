# i18n Preparation — Phase 1

**Status:** Phase 1 implementation constraints; no translated UI changes authorized.
**Scope:** Infrastructure for `ar` (default) and `en`; `fr` is deferred.
**Pilot:** `hala-clinic` only. `amal-x-ray-center` and every other tenant remain Arabic.

## Decisions

### 1. Tenant gate: `i18n_enabled`

- No database flag or migration is used in this phase. The effective `i18n_enabled` value is a code allowlist containing only `hala-clinic`; every other tenant, including `amal-x-ray-center`, evaluates to `false`.
- The request configuration identifies the tenant from the canonical tenant host using the existing tenant-host resolver. Legacy apex URLs are redirected by the existing middleware before rendering.
- The allowlist check is the primary gate and runs before `NEXT_LOCALE` is accessed. The layout also receives only the gated locale and uses Arabic as its fallback.
- Do not add a next-intl routing middleware in this phase: no locale-prefixed URLs or routing changes are required. The existing middleware remains the sole middleware and retains its current order and behavior.
- The existing `clinic_settings.locale` is the tenant default, not the feature gate. Its current schema/API permits only `ar` and `en`; add `fr` support only in the later French phase.

### 2. Middleware composition and order

Keep the existing `middleware.ts` unchanged. It continues to perform canonical host redirects, tenant-root rewrites, Supabase session refresh, and admin guards. The next-intl request configuration is invoked from the root layout; it checks the tenant allowlist before accessing locale cookies. This avoids changing response composition or the behavior of any other tenant.

### 3. `NEXT_LOCALE` cookie policy

- Read or apply `NEXT_LOCALE` only after the request configuration has positively confirmed `i18n_enabled=true`; a cookie is never evidence that a tenant is enabled.
- For disabled or unknown tenants, do not access the cookie and force the effective locale to `ar`.
- For enabled tenants, accept only configured locales (`ar`, `en`); use the valid cookie as the user's preference, then `clinic_settings.locale`, then `ar`.
- Set the cookie as host-only: do not set `Domain=.dentairec.com`. The tenant gate remains mandatory even with host-only cookies, because cookies must not grant access or enable localization.
- The root layout consumes the locale returned by the gated request configuration; it must not read `NEXT_LOCALE` independently.

## Rollout invariant

Until a separate UI rollout is approved, this phase may install/configure the library and prepare message files, but must preserve current rendered content and routing. Hala is the only tenant eligible for locale resolution; Amal and all other clinics remain Arabic regardless of cookies.
