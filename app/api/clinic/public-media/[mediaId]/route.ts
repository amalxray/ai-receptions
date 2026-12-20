import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  authorizeClinicRequest,
  ADMIN_ROLES,
} from '@/lib/services/clinicAuthorization';
import { permissionDenied } from '@/lib/services/permissionGate';
import {
  updateClinicMedia,
  deleteClinicMedia,
} from '@/lib/services/clinicPublicMedia';
import { writeAuditLog } from '@/lib/services/auditService';
import { resolveClinicPublicPageSlug } from '@/lib/services/clinicPublicConfig';

const patchSchema = z.object({
  title: z.string().trim().max(120).nullable().optional(),
  caption: z.string().trim().max(500).nullable().optional(),
  alt_text: z.string().trim().max(500).nullable().optional(),
  category: z.enum(['clinic', 'team', 'equipment', 'cases', 'other']).optional(),
  enabled: z.boolean().optional(),
  display_order: z.number().int().min(0).max(999).optional(),
  cover_path: z.string().min(1).max(600).optional(),
});

type Ctx = { params: { mediaId: string } };

/** PATCH /api/clinic/public-media/[mediaId] — manage_public_page updates metadata / order / visibility. */
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const url = new URL(req.url);
    const clinicId = url.searchParams.get('clinic_id');
    if (!clinicId) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });

    const authorization = await authorizeClinicRequest(req, clinicId);
    if (!authorization.authorized) {
      return NextResponse.json(
        { error: authorization.status === 401 ? 'Unauthorized' : 'Forbidden' },
        { status: authorization.status }
      );
    }
    const denied = await permissionDenied(req, clinicId, 'manage_public_page', { allowedRoles: ADMIN_ROLES });
    if (denied) return denied;

    const body = await req.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid payload', issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) },
        { status: 400 }
      );
    }

    const clinicSlug = await resolveClinicPublicPageSlug(clinicId);
    const result = await updateClinicMedia(clinicId, params.mediaId, parsed.data);
    if (!result.ok) return NextResponse.json({ error: result.message }, { status: result.message === 'Media not found' ? 404 : 400 });

    revalidatePath(`/${encodeURIComponent(clinicSlug)}`, 'page');
    revalidatePath(`/dashboard/${encodeURIComponent(clinicSlug)}/public-page`, 'page');

    await writeAuditLog({
      clinicId,
      actorUserId: authorization.user?.id ?? null,
      action: 'clinic.public_media.update',
      resourceType: 'clinic',
      resourceId: clinicId,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: 'Internal error', message }, { status: 500 });
  }
}

/** DELETE /api/clinic/public-media/[mediaId] — owner removes object + metadata row. */
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const url = new URL(req.url);
    const clinicId = url.searchParams.get('clinic_id');
    if (!clinicId) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });

    const authorization = await authorizeClinicRequest(req, clinicId);
    if (!authorization.authorized) {
      return NextResponse.json(
        { error: authorization.status === 401 ? 'Unauthorized' : 'Forbidden' },
        { status: authorization.status }
      );
    }
    const denied = await permissionDenied(req, clinicId, 'manage_public_page', { allowedRoles: ADMIN_ROLES });
    if (denied) return denied;

    const clinicSlug = await resolveClinicPublicPageSlug(clinicId);
    const result = await deleteClinicMedia(clinicId, params.mediaId);
    if (!result.ok) return NextResponse.json({ error: result.message }, { status: result.message === 'Media not found' ? 404 : 400 });

    revalidatePath(`/${encodeURIComponent(clinicSlug)}`, 'page');
    revalidatePath(`/dashboard/${encodeURIComponent(clinicSlug)}/public-page`, 'page');

    await writeAuditLog({
      clinicId,
      actorUserId: authorization.user?.id ?? null,
      action: 'clinic.public_media.delete',
      resourceType: 'clinic',
      resourceId: clinicId,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: 'Internal error', message }, { status: 500 });
  }
}
