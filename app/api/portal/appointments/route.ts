import { NextResponse } from 'next/server';
import {
  authorizePatientRequest,
  listOwnAppointments,
  PatientPortalError,
} from '@/lib/services/patientPortal';
import { getClinicHours, zonedParts } from '@/lib/services/clinicHours';
import { createBooking, getActiveServiceById } from '@/lib/services/bookingService';
import { isClinicAppointmentInFuture } from '@/lib/services/appointmentEligibility';
import { getClinicSubscriptionAccess, EXPIRED_TRIAL_MESSAGE } from '@/lib/subscription/access';
import { getChatBookingPolicy } from '@/lib/ai/chatBookingPolicy';
import { queueGoogleCalendarSync, syncGoogleCalendarAppointment } from '@/lib/services/googleCalendarSync';
import { createInAppNotification } from '@/lib/notifications/inAppNotifier';
import { tenantDashboardUrl } from '@/lib/services/dashboardPaths';
import { getClinicSlugById } from '@/lib/services/tenantAccess';
import { logEvent } from '@/lib/server/logging';
import { z } from 'zod';

export const dynamic = 'force-dynamic';
const bookingSchema = z.object({
  provider_id: z.string().uuid(),
  service_id: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});

/**
 * GET /api/portal/appointments — own appointments only.
 * clinic_id/patient_id are derived server-side from the session identity;
 * client-supplied identifiers are ignored by design.
 */
export async function GET(req: Request) {
  const auth = await authorizePatientRequest(req);
  if ('error' in auth) {
    const e: PatientPortalError = auth.error;
    return NextResponse.json({ error: e.code }, { status: e.status });
  }
  try {
    const appointments = await listOwnAppointments(auth.identity);
    const { timezone } = await getClinicHours(auth.identity.clinic_id);
    const now = zonedParts(new Date(), timezone);
    return NextResponse.json({ appointments, clinicNow: { date: now.date, time: now.time } });
  } catch (err) {
    logEvent('portal_appointments_query_failed', {
      clinic_id: auth.identity.clinic_id,
      error: err instanceof Error ? err.message : String(err),
    }, 'error');
    return NextResponse.json({ error: 'PORTAL_QUERY_FAILED' }, { status: 500 });
  }
}

/** Create a booking for the authenticated patient; identity fields are never accepted from the body. */
export async function POST(req: Request) {
  const auth = await authorizePatientRequest(req);
  if ('error' in auth) {
    const e: PatientPortalError = auth.error;
    return NextResponse.json({ error: e.code }, { status: e.status });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'INVALID_BOOKING_REQUEST' }, { status: 400 });
  }
  const parsed = bookingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_BOOKING_REQUEST' }, { status: 400 });
  }

  const { provider_id, service_id, date, time } = parsed.data;
  const clinicId = auth.identity.clinic_id;
  const patientId = auth.identity.patient_id;

  try {
    const access = await getClinicSubscriptionAccess(clinicId);
    if (!access.allowed) {
      return NextResponse.json({ error: EXPIRED_TRIAL_MESSAGE, expired: true }, { status: 402 });
    }

    const service = await getActiveServiceById(clinicId, service_id);
    if (!service) return NextResponse.json({ error: 'SERVICE_NOT_FOUND' }, { status: 404 });

    const { timezone } = await getClinicHours(clinicId);
    if (
      !isClinicAppointmentInFuture({
        appointmentDate: date,
        scheduledAt: `${date}T${time}:00.000Z`,
        timezone,
      })
    ) {
      return NextResponse.json({ error: 'APPOINTMENT_MUST_BE_FUTURE' }, { status: 400 });
    }

    const appointment = await createBooking({
      clinicId,
      providerId: provider_id,
      service: service.name,
      serviceId: service.id,
      durationMinutes: service.duration_minutes,
      date,
      time,
      patientId,
      initialStatus: 'tentative',
    });

    try {
      if ((await getChatBookingPolicy(clinicId)).createGoogleCalendarEvent) {
        try {
          await queueGoogleCalendarSync(appointment.id, clinicId);
        } catch (error) {
          logEvent('portal_booking_google_sync_queue_failed', {
            clinic_id: clinicId,
            appointment_id: appointment.id,
            error: error instanceof Error ? error.message : String(error),
          }, 'error');
        }
        void syncGoogleCalendarAppointment(appointment.id).catch((error) => {
          logEvent('portal_booking_google_sync_failed', {
            clinic_id: clinicId,
            appointment_id: appointment.id,
            error: error instanceof Error ? error.message : String(error),
          }, 'error');
        });
      }
    } catch (error) {
      logEvent('portal_booking_google_sync_policy_failed', {
        clinic_id: clinicId,
        appointment_id: appointment.id,
        error: error instanceof Error ? error.message : String(error),
      }, 'warn');
    }

    try {
      const clinicSlug = await getClinicSlugById(clinicId);
      await createInAppNotification({
        clinicId,
        patientId,
        appointmentId: appointment.id,
        event: 'appointment_new',
        title: 'حجز موعد جديد',
        body: `تم حجز موعد جديد بتاريخ ${date} الساعة ${time} (${service.name}).`,
        link: tenantDashboardUrl(clinicSlug ?? clinicId, 'appointments'),
      });
    } catch (error) {
      logEvent('portal_booking_notification_failed', {
        clinic_id: clinicId,
        appointment_id: appointment.id,
        error: error instanceof Error ? error.message : String(error),
      }, 'error');
    }

    return NextResponse.json({
      data: {
        appointment_id: appointment.id,
        date,
        time,
        service: service.name,
        provider_id,
        status: appointment.status,
      },
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logEvent('portal_booking_failed', { clinic_id: clinicId, patient_id: patientId, error: message }, 'error');
    if (message.includes('Provider not found')) {
      return NextResponse.json({ error: 'PROVIDER_NOT_FOUND' }, { status: 404 });
    }
    if (message.includes('Provider is not assigned to this service')) {
      return NextResponse.json({ error: 'PROVIDER_NOT_ASSIGNED' }, { status: 403 });
    }
    if (message.includes('Slot unavailable')) {
      return NextResponse.json({ error: 'SLOT_UNAVAILABLE' }, { status: 409 });
    }
    return NextResponse.json({ error: 'BOOKING_FAILED' }, { status: 500 });
  }
}
