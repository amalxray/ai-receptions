/**
 * CLINIC PUBLIC PAGE OWNER EXPERIENCE — public page management API.
 *
 * GET   — any clinic member (DATA_ROLES): the tenant's public page
 *         configuration (settings + togglable services/providers + URLs).
 * PATCH — requires manage_public_page: update the tenant's public page
 *         settings (sections, description, social links, hidden services/providers,…).
 *
 * Everything is keyed by clinic_id AFTER authorizeClinicRequest, so a user can
 * only ever read/write their own clinic's configuration (tenant isolation).
 * Public-page settings use clinics.settings.public_profile; print settings use
 * clinics.settings.print_config. Both are JSONB and require no schema change.
 */
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  authorizeClinicRequest,
  ADMIN_ROLES,
  DATA_ROLES,
} from '@/lib/services/clinicAuthorization';
import { permissionDenied } from '@/lib/services/permissionGate';
import { logEvent } from '@/lib/server/logging';
import { writeAuditLog } from '@/lib/services/auditService';
import {
  getPublicPageConfig,
  resolveClinicPublicPageSlug,
  updateClinicPrintConfig,
  updatePublicPageConfig,
} from '@/lib/services/clinicPublicConfig';
import {
  PRINT_FONT_FAMILIES,
  PRINT_LOGO_ALIGNMENTS,
  PRINT_LOGO_SIZES,
} from '@/lib/services/clinicPrintConfig';
import { SOCIAL_SHARE_ITEMS } from '@/lib/services/socialShareSettings';

const SECTION_ORDER_KEYS = [
  'hero', 'socialShare', 'about', 'services', 'clinic_services', 'providers', 'hours', 'offers', 'gallery',
  'beforeAfter', 'badges', 'contact', 'bookingCta', 'aiCta', 'qrShare',
  'achievements', 'testimonials', 'articles', 'news',
] as const;

const patchSchema = z.object({
  description: z.string().max(3000).nullable().optional(),
  tagline: z.string().max(300).nullable().optional(),
  about: z.string().max(6000).nullable().optional(),
  cover_url: z.string().max(600).nullable().optional(),
  faq: z.array(z.object({
    question: z.string().trim().min(1).max(300),
    answer: z.string().trim().min(1).max(2000),
  }).strict().required()).max(20).optional(),
  insurance: z.string().trim().max(1000).nullable().optional(),
  google_review_url: z.string().trim().max(600).url()
    .refine((value) => {
      try {
        return new URL(value).protocol === 'https:';
      } catch {
        return false;
      }
    }, 'URL must use HTTPS')
    .nullable().optional(),
  google_review_enabled: z.boolean().optional(),
  google_review_label: z.string().trim().min(1).max(80).nullable().optional(),
  show_phone: z.boolean().optional(),
  show_prices: z.boolean().optional(),
  show_providers: z.boolean().optional(),
  discovery_enabled: z.boolean().optional(),
  social_links: z
    .object({
      facebook: z.string().max(600).nullable().optional(),
      instagram: z.string().max(600).nullable().optional(),
      whatsapp: z.string().max(30).nullable().optional(),
      website: z.string().max(600).nullable().optional(),
      email: z.string().max(255).nullable().optional(),
    })
    .optional(),
  social_share: z
    .object({
      order: z.array(z.enum(SOCIAL_SHARE_ITEMS)).max(SOCIAL_SHARE_ITEMS.length).optional(),
      enabled: z.record(z.enum(SOCIAL_SHARE_ITEMS), z.boolean()).optional(),
    })
    .strict()
    .optional(),
  sections: z.record(z.boolean()).optional(),
  sections_order: z.array(z.enum(SECTION_ORDER_KEYS)).max(SECTION_ORDER_KEYS.length).optional(),
  hidden_services: z.array(z.string().uuid()).optional(),
  hidden_providers: z.array(z.string().uuid()).optional(),
  // Bounded display controls — enums only; the service re-validates before saving.
  display: z
    .object({
      body_text: z.enum(['small', 'medium', 'large']).optional(),
      heading: z.enum(['small', 'medium', 'large']).optional(),
      section_title: z.enum(['small', 'medium', 'large']).optional(),
      image_size: z.enum(['small', 'medium', 'large']).optional(),
      video_size: z.enum(['small', 'medium', 'large']).optional(),
      gallery_spacing: z.enum(['compact', 'normal', 'roomy']).optional(),
      // Cover image polish (bounded — service re-validates integers).
      cover_blur: z.number().int().min(0).max(20).optional(),
      cover_position: z.enum(['center', 'top', 'bottom', 'left', 'right']).optional(),
      cover_offset_y: z.number().int().min(0).max(100).optional(),
      cover_height: z.number().int().min(200).max(800).optional(),
      cover_fit: z.enum(['cover', 'contain']).optional(),
      // News ticker sizing (bounded enums — renderer maps to approved classes).
      news_height: z.enum(['xs', 'sm', 'md', 'lg', 'xl']).optional(),
      news_font: z.enum(['sm', 'base', 'lg', 'xl', '2xl']).optional(),
    })
    .optional(),
  // PHASE L — bounded theme (hex colors + enums only; service re-validates).
  theme: z
    .object({
      primary_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      background_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      text_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      button_shape: z.enum(['pill', 'rounded', 'squared']).optional(),
      button_size: z.enum(['small', 'medium', 'large']).optional(),
      button_shadow: z.boolean().optional(),
      button_zoom: z.boolean().optional(),
    })
    .optional(),
  print_config: z.object({
    header_color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    font_family: z.enum(PRINT_FONT_FAMILIES),
    show_phone: z.boolean(),
    show_address: z.boolean(),
    show_footer: z.boolean(),
    footer_text: z.string(),
    tax_number: z.string().optional(),
    commercial_register: z.string().optional(),
    logo_align: z.enum(PRINT_LOGO_ALIGNMENTS),
    logo_size: z.enum(PRINT_LOGO_SIZES),
    labels: z.object({
      name: z.string().max(100).optional(),
      service: z.string().max(100).optional(),
      amount: z.string().max(100).optional(),
      date: z.string().max(100).optional(),
      receipt_number: z.string().max(100).optional(),
      invoice_number: z.string().max(100).optional(),
      remaining: z.string().max(100).optional(),
    }).strict().optional(),
  }).strict().optional(),
});

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const clinicId = url.searchParams.get('clinic_id');
    if (!clinicId) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });

    const permission = await permissionDenied(req, clinicId, 'view_public_page', { allowedRoles: DATA_ROLES });
    if (permission) return permission;

    const config = await getPublicPageConfig(clinicId);
    if (!config) return NextResponse.json({ error: 'Clinic not found' }, { status: 404 });

    return NextResponse.json({ data: config });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logEvent('public_page_get_error', { error: message }, 'error');
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const url = new URL(req.url);
    const clinicId = url.searchParams.get('clinic_id');
    if (!clinicId) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });

    const authorization = await authorizeClinicRequest(req, clinicId);
    if (!authorization.authorized) {
      return NextResponse.json({ error: authorization.status === 401 ? 'Unauthorized' : 'Forbidden' }, { status: authorization.status });
    }
    const permission = await permissionDenied(req, clinicId, 'manage_public_page', { allowedRoles: ADMIN_ROLES });
    if (permission) return permission;

    const body = await req.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid payload', issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) },
        { status: 400 }
      );
    }

    const clinicSlug = await resolveClinicPublicPageSlug(clinicId);
    const publicPagePatch = { ...parsed.data };
    delete publicPagePatch.print_config;
    if (Object.keys(publicPagePatch).length > 0) {
      const faq = publicPagePatch.faq?.map((item) => {
        if (!item.question || !item.answer) throw new Error('Validated FAQ item is missing required text');
        return { question: item.question, answer: item.answer };
      });
      const result = await updatePublicPageConfig(clinicId, { ...publicPagePatch, faq });
      if (!result.ok) return NextResponse.json({ error: result.message }, { status: 400 });
    }

    if (parsed.data.print_config) {
      const result = await updateClinicPrintConfig(clinicId, parsed.data.print_config);
      if (!result.ok) return NextResponse.json({ error: result.message }, { status: 400 });
    }

    revalidatePath(`/${encodeURIComponent(clinicSlug)}`, 'page');
    revalidatePath(`/dashboard/${encodeURIComponent(clinicSlug)}/public-page`, 'page');

    await writeAuditLog({
      clinicId,
      actorUserId: authorization.user?.id ?? null,
      action: parsed.data.print_config && Object.keys(publicPagePatch).length === 0
        ? 'clinic.print_config.update'
        : 'clinic.public_page.update',
      resourceType: 'clinic',
      resourceId: clinicId,
    });

    const config = await getPublicPageConfig(clinicId);
    return NextResponse.json({ data: config });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logEvent('public_page_patch_error', { error: message }, 'error');
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
