import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeClinicRequest } from '@/lib/services/clinicAuthorization';
import { deleteCatalogService, updateCatalogService } from '@/lib/services/clinicServiceCatalog';
import { logEvent } from '@/lib/server/logging';
import { isActivityType, type ActivityType } from '@/lib/services/activityTypes';
import { clinicHasActivity } from '@/lib/services/clinicActivities';

const PRICING_TYPES = ['unspecified', 'fixed', 'estimate', 'range', 'case_by_case'] as const;

function parseRequestedActivity(value: string | null): ActivityType | undefined {
  if (!value) return undefined;
  return isActivityType(value) ? value : undefined;
}

const serviceUpdateSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    description: z.string().max(1000).optional().nullable(),
    duration_minutes: z.coerce.number().int().min(5).max(480).optional(),
    price: z.coerce.number().min(0).optional().nullable(),
    pricing_type: z.enum(PRICING_TYPES).optional(),
    price_min: z.coerce.number().min(0).optional().nullable(),
    price_max: z.coerce.number().min(0).optional().nullable(),
    price_visible_to_patients: z.boolean().optional(),
    active: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.pricing_type === 'range') {
      if (val.price_min == null) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['price_min'], message: 'الحد الأدنى للسعر مطلوب للنطاق السعري.' });
      }
      if (val.price_max == null) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['price_max'], message: 'الحد الأعلى للسعر مطلوب للنطاق السعري.' });
      }
    }
    if (val.price_min != null && val.price_max != null && val.price_min > val.price_max) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['price_max'], message: 'يجب ألا يقل السعر الأعلى عن السعر الأدنى.' });
    }
  });

/**
 * B18 — ACTIVITY-AWARE: reads/writes the catalog owned by this tenant's
 * `activity_type` (imaging_services / lab_services / clinic_services) and keeps
 * the canonical clinic_services mirror in sync, so dashboard edits actually
 * reach the public space. See `lib/services/clinicServiceCatalog.ts`.
 */

export async function PUT(req: Request) {
  try {
    const { pathname, searchParams } = new URL(req.url);
    const serviceId = pathname.split('/').filter(Boolean).pop();
    const clinicId = searchParams.get('clinic_id');
    if (!serviceId) return NextResponse.json({ error: 'service_id is required' }, { status: 400 });
    if (!clinicId) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });

    const authorization = await authorizeClinicRequest(req, clinicId);
    if (!authorization.authorized) {
      return NextResponse.json({ error: authorization.status === 401 ? 'Unauthorized' : 'Forbidden' }, { status: authorization.status });
    }

    const requestedActivityParam = searchParams.get('activity');
    const requestedActivity: ActivityType | undefined = parseRequestedActivity(requestedActivityParam);
    if (requestedActivityParam && !requestedActivity) {
      return NextResponse.json({ error: 'INVALID_ACTIVITY' }, { status: 400 });
    }
    if (requestedActivity && !(await clinicHasActivity(clinicId, requestedActivity))) {
      return NextResponse.json({ error: 'ACTIVITY_NOT_ENABLED' }, { status: 403 });
    }

    const body = await req.json();
    const parsed = serviceUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid service payload', details: parsed.error.errors }, { status: 400 });
    }

    const data = await updateCatalogService(clinicId, serviceId, parsed.data, requestedActivity || undefined);

    logEvent('clinic_service_updated', { clinic_id: clinicId, service_id: serviceId });
    return NextResponse.json({ data });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message === 'SERVICE_NAME_TAKEN') {
      return NextResponse.json({ error: 'A service with this name already exists' }, { status: 409 });
    }
    logEvent('clinic_services_put_error', { error: message }, 'error');
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { pathname, searchParams } = new URL(req.url);
    const serviceId = pathname.split('/').filter(Boolean).pop();
    const clinicId = searchParams.get('clinic_id');
    if (!serviceId) return NextResponse.json({ error: 'service_id is required' }, { status: 400 });
    if (!clinicId) return NextResponse.json({ error: 'clinic_id is required' }, { status: 400 });

    const authorization = await authorizeClinicRequest(req, clinicId);
    if (!authorization.authorized) {
      return NextResponse.json({ error: authorization.status === 401 ? 'Unauthorized' : 'Forbidden' }, { status: authorization.status });
    }

    const requestedActivityParam = searchParams.get('activity');
    const requestedActivity: ActivityType | undefined = parseRequestedActivity(requestedActivityParam);
    if (requestedActivityParam && !requestedActivity) {
      return NextResponse.json({ error: 'INVALID_ACTIVITY' }, { status: 400 });
    }
    if (requestedActivity && !(await clinicHasActivity(clinicId, requestedActivity))) {
      return NextResponse.json({ error: 'ACTIVITY_NOT_ENABLED' }, { status: 403 });
    }

    const deleted = await deleteCatalogService(clinicId, serviceId, requestedActivity || undefined);
    if (!deleted) return NextResponse.json({ error: 'Service not found' }, { status: 404 });

    logEvent('clinic_service_deleted', { clinic_id: clinicId, service_id: serviceId });
    return NextResponse.json({ success: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logEvent('clinic_services_delete_error', { error: message }, 'error');
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
