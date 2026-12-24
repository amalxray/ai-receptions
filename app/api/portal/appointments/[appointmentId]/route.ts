import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  authorizePatientRequest,
  cancelOwnAppointment,
  PatientPortalError,
} from '@/lib/services/patientPortal';
import {
  rescheduleAppointment,
  RescheduleError,
  RESCHEDULE_HTTP_STATUS,
  RESCHEDULE_USER_MESSAGE,
} from '@/lib/services/appointmentReschedule';
import { logEvent } from '@/lib/server/logging';

export const dynamic = 'force-dynamic';

const appointmentIdSchema = z.string().uuid();
const rescheduleSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});

type RouteContext = { params: { appointmentId: string } };

function patientErrorResponse(error: PatientPortalError) {
  return NextResponse.json({ error: error.code }, { status: error.status });
}

export async function DELETE(req: Request, { params }: RouteContext) {
  const auth = await authorizePatientRequest(req);
  if ('error' in auth) return patientErrorResponse(auth.error);

  const parsedId = appointmentIdSchema.safeParse(params.appointmentId);
  if (!parsedId.success) {
    return NextResponse.json({ error: 'INVALID_APPOINTMENT_ID' }, { status: 400 });
  }

  try {
    const appointment = await cancelOwnAppointment(auth.identity, parsedId.data);
    return NextResponse.json({ data: appointment });
  } catch (error) {
    if (error instanceof PatientPortalError) return patientErrorResponse(error);
    logEvent('portal_appointment_cancel_failed', {
      clinic_id: auth.identity.clinic_id,
      appointment_id: parsedId.data,
      error: error instanceof Error ? error.message : String(error),
    }, 'error');
    return NextResponse.json({ error: 'APPOINTMENT_CANCEL_FAILED' }, { status: 500 });
  }
}

export async function PATCH(req: Request, { params }: RouteContext) {
  const auth = await authorizePatientRequest(req);
  if ('error' in auth) return patientErrorResponse(auth.error);

  const parsedId = appointmentIdSchema.safeParse(params.appointmentId);
  if (!parsedId.success) {
    return NextResponse.json({ error: 'INVALID_APPOINTMENT_ID' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'INVALID_RESCHEDULE_REQUEST' }, { status: 400 });
  }
  const parsed = rescheduleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_RESCHEDULE_REQUEST' }, { status: 400 });
  }

  try {
    const appointment = await rescheduleAppointment({
      clinicId: auth.identity.clinic_id,
      patientId: auth.identity.patient_id,
      appointmentId: parsedId.data,
      date: parsed.data.date,
      time: parsed.data.time,
    });
    return NextResponse.json({
      data: {
        id: appointment.id,
        date: appointment.appointment_date,
        time: appointment.scheduled_at.slice(11, 16),
        status: appointment.status,
      },
    });
  } catch (error) {
    if (error instanceof RescheduleError) {
      return NextResponse.json({
        error: RESCHEDULE_USER_MESSAGE[error.code],
        code: error.code,
      }, { status: RESCHEDULE_HTTP_STATUS[error.code] });
    }
    logEvent('portal_appointment_reschedule_failed', {
      clinic_id: auth.identity.clinic_id,
      appointment_id: parsedId.data,
      error: error instanceof Error ? error.message : String(error),
    }, 'error');
    return NextResponse.json({ error: 'APPOINTMENT_RESCHEDULE_FAILED' }, { status: 500 });
  }
}
