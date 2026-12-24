import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  listOwn: vi.fn(),
  cancelOwn: vi.fn(),
  createBooking: vi.fn(),
  getService: vi.fn(),
  getClinicHours: vi.fn(),
  getSubscriptionAccess: vi.fn(),
  getBookingPolicy: vi.fn(),
  queueCalendarSync: vi.fn(),
  syncCalendar: vi.fn(),
  createNotification: vi.fn(),
  getClinicSlug: vi.fn(),
  reschedule: vi.fn(),
  logEvent: vi.fn(),
}));

vi.mock('@/lib/services/patientPortal', () => ({
  authorizePatientRequest: mocks.authorize,
  listOwnAppointments: mocks.listOwn,
  cancelOwnAppointment: mocks.cancelOwn,
  PatientPortalError: class PatientPortalError extends Error {
    code: string;
    status: number;
    constructor(code: string, status = 401) {
      super(code);
      this.code = code;
      this.status = status;
    }
  },
}));

vi.mock('@/lib/services/clinicHours', () => ({
  getClinicHours: mocks.getClinicHours,
  zonedParts: vi.fn(() => ({ date: '2030-01-01', time: '10:00' })),
}));

vi.mock('@/lib/services/bookingService', () => ({
  createBooking: mocks.createBooking,
  getActiveServiceById: mocks.getService,
}));

vi.mock('@/lib/subscription/access', () => ({
  getClinicSubscriptionAccess: mocks.getSubscriptionAccess,
  EXPIRED_TRIAL_MESSAGE: 'expired',
}));

vi.mock('@/lib/ai/chatBookingPolicy', () => ({
  getChatBookingPolicy: mocks.getBookingPolicy,
}));

vi.mock('@/lib/services/googleCalendarSync', () => ({
  queueGoogleCalendarSync: mocks.queueCalendarSync,
  syncGoogleCalendarAppointment: mocks.syncCalendar,
}));

vi.mock('@/lib/notifications/inAppNotifier', () => ({
  createInAppNotification: mocks.createNotification,
}));

vi.mock('@/lib/services/dashboardPaths', () => ({
  tenantDashboardUrl: vi.fn(() => '/dashboard/clinic/appointments'),
}));

vi.mock('@/lib/services/tenantAccess', () => ({
  getClinicSlugById: mocks.getClinicSlug,
}));

vi.mock('@/lib/services/appointmentReschedule', () => ({
  rescheduleAppointment: mocks.reschedule,
  RescheduleError: class RescheduleError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  },
  RESCHEDULE_HTTP_STATUS: { conflict: 409 },
  RESCHEDULE_USER_MESSAGE: { conflict: 'conflict' },
}));

vi.mock('@/lib/server/logging', () => ({
  logEvent: mocks.logEvent,
}));

import { GET as identityGET } from '@/app/api/portal/identity/route';
import { GET as appointmentsGET, POST as appointmentsPOST } from '@/app/api/portal/appointments/route';
import {
  DELETE as appointmentDELETE,
  PATCH as appointmentPATCH,
} from '@/app/api/portal/appointments/[appointmentId]/route';

const IDENTITY = {
  id: 'i1',
  clinic_id: '11111111-1111-1111-1111-111111111111',
  patient_id: '22222222-2222-2222-2222-222222222222',
  email: 'p@x.com',
};

function err(code: string, status: number) {
  const e = new Error(code) as Error & { code: string; status: number };
  (e as any).code = code;
  (e as any).status = status;
  return e;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getClinicHours.mockResolvedValue({ timezone: 'Asia/Hebron' });
  mocks.getSubscriptionAccess.mockResolvedValue({ allowed: true });
  mocks.getBookingPolicy.mockResolvedValue({ createGoogleCalendarEvent: false });
  mocks.getService.mockResolvedValue({ id: 'service-1', name: 'كشف', duration_minutes: 30 });
  mocks.createBooking.mockResolvedValue({
    id: 'appointment-1',
    scheduled_at: '2099-01-01T10:00:00.000Z',
    status: 'tentative',
    booking_token: 'secret-token',
  });
  mocks.getClinicSlug.mockResolvedValue('clinic');
});

describe('GET /api/portal/identity', () => {
  it('blocks unauthenticated (401)', async () => {
    mocks.authorize.mockResolvedValue({ error: err('PATIENT_UNAUTHENTICATED', 401) });
    const res = await identityGET(new Request('https://x.test/api/portal/identity'));
    expect(res.status).toBe(401);
    expect(((await res.json()) as any).error).toBe('PATIENT_UNAUTHENTICATED');
  });

  it('reports an identity that has not been linked to a patient', async () => {
    mocks.authorize.mockResolvedValue({ error: err('NO_ACTIVE_PATIENT_IDENTITY', 403) });
    const res = await identityGET(new Request('https://x.test/api/portal/identity'));
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).linked).toBe(false);
  });

  it('returns the session-derived identity (never client-supplied)', async () => {
    mocks.authorize.mockResolvedValue({ identity: IDENTITY });
    const res = await identityGET(
      new Request('https://x.test/api/portal/identity?patient_id=EVIL&clinic_id=EVIL')
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.identity).toEqual({
      clinic_id: IDENTITY.clinic_id,
      patient_id: IDENTITY.patient_id,
      email: IDENTITY.email,
    });
  });
});

describe('GET /api/portal/appointments', () => {
  it('blocks unauthenticated (401)', async () => {
    mocks.authorize.mockResolvedValue({ error: err('PATIENT_UNAUTHENTICATED', 401) });
    const res = await appointmentsGET(new Request('https://x.test/api/portal/appointments'));
    expect(res.status).toBe(401);
  });

  it('returns own appointments for a valid identity', async () => {
    mocks.authorize.mockResolvedValue({ identity: IDENTITY });
    mocks.listOwn.mockResolvedValue([{ id: 'a1' }]);
    const res = await appointmentsGET(new Request('https://x.test/api/portal/appointments'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.appointments).toEqual([{ id: 'a1' }]);
    expect(body.clinicNow).toEqual({ date: '2030-01-01', time: '10:00' });
    // reads are keyed by the identity, ignoring any client params
    expect(mocks.listOwn).toHaveBeenCalledWith(IDENTITY);
  });

  it('fails closed on query error (500, no leakage)', async () => {
    mocks.authorize.mockResolvedValue({ identity: IDENTITY });
    mocks.listOwn.mockRejectedValue(new Error('db down'));
    const res = await appointmentsGET(new Request('https://x.test/api/portal/appointments'));
    expect(res.status).toBe(500);
    expect(((await res.json()) as any).error).toBe('PORTAL_QUERY_FAILED');
  });
});

describe('POST /api/portal/appointments', () => {
  it('creates only for the patient and clinic in the authenticated identity', async () => {
    mocks.authorize.mockResolvedValue({ identity: IDENTITY });
    const res = await appointmentsPOST(new Request('https://x.test/api/portal/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patient_id: 'attacker-patient',
        clinic_id: 'attacker-clinic',
        provider_id: '33333333-3333-3333-3333-333333333333',
        service_id: '44444444-4444-4444-4444-444444444444',
        date: '2099-01-01',
        time: '10:00',
      }),
    }));

    expect(res.status).toBe(201);
    expect(mocks.createBooking).toHaveBeenCalledWith(expect.objectContaining({
      clinicId: IDENTITY.clinic_id,
      patientId: IDENTITY.patient_id,
      providerId: '33333333-3333-3333-3333-333333333333',
      serviceId: 'service-1',
    }));
    expect(((await res.json()) as any).data.booking_token).toBeUndefined();
  });
});

describe('patient-owned appointment mutations', () => {
  it('scopes cancellation to the authenticated patient', async () => {
    mocks.authorize.mockResolvedValue({ identity: IDENTITY });
    mocks.cancelOwn.mockResolvedValue({ id: 'appointment-1', status: 'cancelled' });
    const res = await appointmentDELETE(
      new Request('https://x.test/api/portal/appointments/55555555-5555-5555-5555-555555555555', { method: 'DELETE' }),
      { params: { appointmentId: '55555555-5555-5555-5555-555555555555' } }
    );

    expect(res.status).toBe(200);
    expect(mocks.cancelOwn).toHaveBeenCalledWith(IDENTITY, '55555555-5555-5555-5555-555555555555');
  });

  it('passes the session patient id to the reschedule service', async () => {
    mocks.authorize.mockResolvedValue({ identity: IDENTITY });
    mocks.reschedule.mockResolvedValue({
      id: 'appointment-1',
      appointment_date: '2099-01-02',
      scheduled_at: '2099-01-02T11:00:00.000Z',
      status: 'confirmed',
    });
    const appointmentId = '55555555-5555-5555-5555-555555555555';
    const res = await appointmentPATCH(
      new Request(`https://x.test/api/portal/appointments/${appointmentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: '2099-01-02', time: '11:00', patient_id: 'attacker-patient' }),
      }),
      { params: { appointmentId } }
    );

    expect(res.status).toBe(200);
    expect(mocks.reschedule).toHaveBeenCalledWith({
      clinicId: IDENTITY.clinic_id,
      patientId: IDENTITY.patient_id,
      appointmentId,
      date: '2099-01-02',
      time: '11:00',
    });
  });
});
