import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';
import { FOUNDING_SLOTS_TOTAL } from '@/lib/landing/landing-copy';
import { TRIAL_DAYS } from '@/lib/subscription/plans';
import { addClinicSubdomain } from '@/lib/vercel/domains';
import { persistClinicProvisioning } from '@/lib/services/clinicProvisioning';
import { recordGrowthMilestoneEvent } from '@/lib/analytics/growthMilestoneEvents';
import { recordGrowthAcquisitionEvent } from '@/lib/analytics/growthAcquisitionEvents';
import { getAttributableGa4SessionId, normalizeGa4ClientId } from '@/lib/analytics/ga4SessionId';
import { findUniqueProspectMatch, linkProspectToClinic } from '@/lib/services/prospectIdentity';
import { validateEnabledActivities, type ActivityType } from '@/lib/services/activityTypes';

const registerSchema = z.object({
  email: z.string().email('A valid email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  clinic_name: z.string().min(1).max(200),
  clinic_slug: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9-]+$/, 'slug must be lowercase letters, numbers, and dashes'),
  phone: z.string().trim().max(30).optional(),
  activity_type: z.enum(['clinic', 'imaging_center', 'dental_lab']).default('clinic'),
  enabled_activities: z.array(z.enum(['clinic', 'imaging_center', 'dental_lab'])).min(1).max(3).optional(),
  country: z.enum(['PS', 'SA', 'AE', 'JO', 'KW']),
  city: z.string().trim().max(120).nullable().optional(),
  analytics_consent: z.unknown().optional(),
  ga_client_id: z.unknown().optional(),
  ga_session_id: z.unknown().optional(),
  attribution: z.object({
    source: z.string().trim().max(100).optional(),
    utm_source: z.string().trim().max(100).optional(),
    utm_campaign: z.string().trim().max(100).optional(),
    utm_content: z.string().trim().max(100).optional(),
  }).optional(),
}).superRefine((value, context) => {
  if (!value.enabled_activities) return;
  if (!validateEnabledActivities(value.enabled_activities, value.activity_type)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['enabled_activities'], message: 'Enabled activities must be unique and include the primary activity' });
  }
});

/**
 * Server-side clinic registration.
 *
 * Previously client-side `supabase.auth.signUp()` was used, but the remote
 * Supabase project has email confirmation ENABLED. An unconfirmed signUp
 * returns NO session (and NO access_token), which caused the register page
 * to abort before this route was ever called — leaving users with an auth
 * account but NO clinic, NO clinic_users membership, and NO dashboard access.
 *
 * Fix: create the auth user here with `email_confirm: true` (service-role,
 * server-only) so every registered doctor deterministically gets:
 *   1. an auth.users row (confirmed → can log in immediately)
 *   2. a `clinics` row
 *   3. a `clinic_users` owner membership
 *   4. a 30-day `free_trial` subscription
 *
 * Founding-members offer: if fewer than FOUNDING_SLOTS_TOTAL clinics are
 * already founding members, this new clinic locks the founding price
 * (is_founding_member=true, founding_price_locked_at=now()).
 *
 * Rollback: if clinic, subscription, or membership creation fails, the clinic
 * and auth user are deleted so no half-registered accounts remain.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid registration payload', details: parsed.error.errors },
        { status: 400 }
      );
    }

    const {
      email,
      password,
      clinic_name,
      clinic_slug,
      activity_type,
      enabled_activities: submittedActivities,
      country,
      city,
      phone,
      analytics_consent,
      ga_client_id,
      ga_session_id,
      attribution: rawAttribution,
    } = parsed.data;
    const enabledActivities: ActivityType[] = submittedActivities ?? [activity_type];
    const gaClientId = analytics_consent === true
      ? normalizeGa4ClientId(ga_client_id)
      : null;
    const gaSessionId = analytics_consent === true
      ? getAttributableGa4SessionId(ga_session_id)
      : null;
    const growthAttribution = {
      source: rawAttribution?.source ?? 'website_registration',
      utm_source: rawAttribution?.utm_source ?? null,
      utm_campaign: rawAttribution?.utm_campaign ?? null,
      utm_content: rawAttribution?.utm_content ?? null,
    };
    const clinicSettings = {
      timezone: 'Asia/Jerusalem',
      default_appointment_duration_minutes: 30,
      growth_attribution: growthAttribution,
    };

    // Check slug uniqueness before creating anything
    const { data: existingClinic } = await supabaseAdmin
      .from('clinics')
      .select('id')
      .eq('slug', clinic_slug)
      .is('deleted_at', null)
      .maybeSingle();
    if (existingClinic) {
      return NextResponse.json(
        { error: 'This clinic URL is already taken. Please choose another.' },
        { status: 409 }
      );
    }

    let prospectMatch: Awaited<ReturnType<typeof findUniqueProspectMatch>> = null;
    try {
      prospectMatch = await findUniqueProspectMatch({ email, phone });
    } catch (identityError) {
      logEvent('prospect_identity_lookup_failed', {
        clinic_slug,
        error: identityError instanceof Error ? identityError.message : 'Unknown error',
      }, 'warn');
    }
    await recordGrowthAcquisitionEvent({
      type: 'registration_started',
      sourceKey: `registration_started:${clinic_slug}`,
      prospectId: prospectMatch?.prospect.id,
      source: growthAttribution.source,
      utmSource: growthAttribution.utm_source,
      utmCampaign: growthAttribution.utm_campaign,
      utmContent: growthAttribution.utm_content,
      sessionId: gaSessionId ?? undefined,
      metadata: {
        stage: 'registration_started',
        ...(gaClientId ? { ga_client_id: gaClientId } : {}),
      },
    });

    // Create the auth user — confirmed so login works immediately,
    // regardless of the remote project's email-confirmation setting.
    const { data: created, error: createUserError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

    if (createUserError) {
      // Clean duplicate-email error
      if (/already\s+(been\s+)?registered/i.test(createUserError.message)) {
        return NextResponse.json(
          { error: 'This email is already registered. Please log in.' },
          { status: 409 }
        );
      }
      throw new Error(createUserError.message);
    }

    const userId = created.user.id;
    interface ClinicRow {
      id: string;
      name: string;
      slug: string;
    }
    let clinic: ClinicRow | null = null;

    try {
      // Founding-members offer: if fewer than FOUNDING_SLOTS_TOTAL clinics are
      // already founding members, this new clinic locks the founding price.
      // The `is_founding_member` column comes from migration
      // db/migrations/20260821_founding_member_clinics.sql. If the column is
      // not present yet (migration not applied) we safely skip the check and
      // leave the defaults (is_founding_member=false).
      let isFoundingMember = false;
      let foundingPriceLockedAt: string | null = null;
      try {
        const { count, error: countErr } = await supabaseAdmin
          .from('clinics')
          .select('id', { count: 'exact', head: true })
          .eq('is_founding_member', true)
          .is('deleted_at', null);
        if (!countErr && (count ?? 0) < FOUNDING_SLOTS_TOTAL) {
          isFoundingMember = true;
          foundingPriceLockedAt = new Date().toISOString();
        }
      } catch {
        // Ignore — if the column doesn't exist, fall back to non-founding.
      }

      // Create the clinic. If the founding-member columns are not yet present
      // (migration 20260821 not applied), the insert falls back to the base
      // columns so registration is never blocked by the migration state.
      let clinicError: { message: string } | null = null;

      const foundingInsert = await supabaseAdmin
        .from('clinics')
        .insert({
          name: clinic_name,
          slug: clinic_slug,
          activity_type,
          enabled_activities: enabledActivities,
          country,
          city: city || null,
          ...(phone ? { phone } : {}),
          settings: clinicSettings,
          is_founding_member: isFoundingMember,
          founding_price_locked_at: foundingPriceLockedAt,
        })
        .select('id, name, slug')
        .single();

      if (foundingInsert.error && /does not exist|could not find/i.test(foundingInsert.error.message)) {
        const baseInsert = await supabaseAdmin
          .from('clinics')
          .insert({
            name: clinic_name,
            slug: clinic_slug,
            activity_type,
            enabled_activities: enabledActivities,
            country,
            city: city || null,
            ...(phone ? { phone } : {}),
            settings: clinicSettings,
          })
          .select('id, name, slug')
          .single();
        clinic = baseInsert.data;
        clinicError = baseInsert.error;
      } else {
        clinic = foundingInsert.data;
        clinicError = foundingInsert.error;
      }

      if (clinicError) throw new Error(clinicError.message);
      if (!clinic) throw new Error('Clinic creation returned no row');

      let matchedProspectId: string | undefined;
      try {
        const prospectMatch = await findUniqueProspectMatch({ email, phone });
        if (prospectMatch) {
          matchedProspectId = prospectMatch.prospect.id;
          await linkProspectToClinic({
            prospect: prospectMatch.prospect,
            method: prospectMatch.method,
            clinicId: clinic.id,
            source: growthAttribution.source,
            utmSource: growthAttribution.utm_source,
            utmCampaign: growthAttribution.utm_campaign,
            utmContent: growthAttribution.utm_content,
          });
        }
      } catch (identityError) {
        logEvent('prospect_clinic_identity_link_failed', {
          clinic_id: clinic.id,
          error: identityError instanceof Error ? identityError.message : 'Unknown error',
        }, 'warn');
      }

      await recordGrowthAcquisitionEvent({
        type: 'registration_completed',
        sourceKey: `registration_completed:${clinic.id}`,
        prospectId: matchedProspectId,
        source: growthAttribution.source,
        utmSource: growthAttribution.utm_source,
        utmCampaign: growthAttribution.utm_campaign,
        utmContent: growthAttribution.utm_content,
        sessionId: gaSessionId ?? undefined,
        metadata: gaClientId ? { ga_client_id: gaClientId } : undefined,
      });

      // Every new clinic starts with the canonical 30-day trial plan.
      const trialStartedAt = new Date();
      const trialEndsAt = new Date(trialStartedAt.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
      const trialEndsAtIso = trialEndsAt.toISOString();
      const { error: subError } = await supabaseAdmin.from('subscriptions').insert({
        clinic_id: clinic.id,
        plan_id: 'free_trial',
        billing_status: 'trial',
        status: 'trialing',
        current_period_start: trialStartedAt.toISOString(),
        current_period_end: trialEndsAtIso,
        trial_end: trialEndsAtIso,
        cancel_at_period_end: false,
        deleted_at: null,
      });

      if (subError) {
        logEvent('trial_subscription_failed', { clinic_id: clinic.id, error: subError.message }, 'error');
        throw new Error('TRIAL_SUBSCRIPTION_FAILED');
      }
      // Create owner membership
      const { error: memberError } = await supabaseAdmin.from('clinic_users').insert({
        clinic_id: clinic.id,
        user_id: userId,
        role: 'owner',
      });
      if (memberError) throw new Error(memberError.message);

      logEvent('clinic_registered', { clinic_id: clinic.id, user_id: userId });
      await recordGrowthMilestoneEvent({
        clinicId: clinic.id,
        eventType: 'clinic_registered',
        attribution: {
          source: growthAttribution.source,
          utmSource: growthAttribution.utm_source,
          utmCampaign: growthAttribution.utm_campaign,
          utmContent: growthAttribution.utm_content,
        },
      });

      // Best-effort tenant provisioning: register `{slug}.dentairec.com` on the
      // Vercel project and persist the state in settings.tenant. Must NEVER
      // fail registration — every failure path is swallowed and logged.
      try {
        const sub = await addClinicSubdomain(clinic.slug);
        if (sub.success) {
          await persistClinicProvisioning(clinic.id, {
            subdomain: sub.domain,
            subdomain_status: 'active',
          });
        } else {
          await persistClinicProvisioning(clinic.id, {
            subdomain_status: 'failed',
            subdomain_error: sub.error,
          });
        }
        logEvent(
          'clinic_subdomain_provisioned',
          {
            clinic_id: clinic.id,
            subdomain: sub.success ? sub.domain : null,
            ok: sub.success,
            already_existed: sub.success ? sub.alreadyExisted : null,
          },
          sub.success ? 'info' : 'warn'
        );
      } catch (provisionErr) {
        logEvent('clinic_subdomain_provisioning_error', {
          clinic_id: clinic.id,
          error: provisionErr instanceof Error ? provisionErr.message : String(provisionErr),
        }, 'error');
      }

      return NextResponse.json({ data: clinic }, { status: 201 });
    } catch (err) {
      // Roll back clinic data before removing the auth user so a failed
      // subscription or membership insert cannot leave a partial registration.
      const message = err instanceof Error ? err.message : String(err);
      if (clinic) {
        const { error: clinicRollbackError } = await supabaseAdmin
          .from('clinics')
          .delete()
          .eq('id', clinic.id);
        if (clinicRollbackError) {
          logEvent('clinic_register_rollback_failed', {
            clinic_id: clinic.id,
            error: clinicRollbackError.message,
          }, 'error');
        }
      }

      const { error: rollbackError } = await supabaseAdmin.auth.admin.deleteUser(userId);
      if (rollbackError) {
        logEvent('auth_register_rollback_failed', {
          user_id: userId,
          error: rollbackError.message,
        }, 'error');
      }
      throw new Error(message);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logEvent('auth_register_error', { error: message }, 'error');
    return NextResponse.json(
      { error: message === 'TRIAL_SUBSCRIPTION_FAILED' ? 'تعذر إنشاء التجربة' : 'Internal server error' },
      { status: 500 }
    );
  }
}
