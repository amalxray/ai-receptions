import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  permissionDenied: vi.fn(),
  findOrCreatePatient: vi.fn(),
  requestQuery: {
    maybeSingle: vi.fn(),
  },
  updateQuery: {
    is: vi.fn(),
  },
}));

vi.mock('@/lib/services/clinicAuthorization', () => ({
  authorizeClinicRequest: mocks.authorize,
  DATA_ROLES: ['owner', 'admin', 'manager', 'doctor', 'receptionist', 'staff'],
}));

vi.mock('@/lib/services/permissionGate', () => ({
  permissionDenied: mocks.permissionDenied,
}));

vi.mock('@/lib/services/bookingService', () => ({
  findOrCreatePatient: mocks.findOrCreatePatient,
}));

vi.mock('@/lib/server/logging', () => ({
  logEvent: vi.fn(),
}));

const imagingRequestSelect = {
  eq: vi.fn(() => imagingRequestSelect),
  is: vi.fn(() => imagingRequestSelect),
  maybeSingle: mocks.requestQuery.maybeSingle,
};

const imagingRequestUpdate = {
  eq: vi.fn(() => imagingRequestUpdate),
  is: vi.fn(async () => ({ error: null })),
};

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: vi.fn((table: string) => {
      if (table !== 'imaging_requests') throw new Error(`unexpected table ${table}`);
      return {
        select: vi.fn(() => imagingRequestSelect),
        update: vi.fn(() => imagingRequestUpdate),
      };
    }),
  },
}));

import { POST } from '@/app/api/imaging/requests/[requestId]/create-patient/route';

const CENTER_A = '11111111-1111-1111-1111-111111111111';
const CENTER_B = '22222222-2222-2222-2222-222222222222';
const REQUEST_ID = '33333333-3333-3333-3333-333333333333';

function request(centerId: string) {
  return new Request(`https://test.local/api/imaging/requests/${REQUEST_ID}/create-patient`, {
    method: 'POST',
    headers: {
      authorization: 'Bearer test-token',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ clinic_id: centerId, phone: '+970 50 000 0000' }),
  });
}

describe('imaging center create-patient route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.findOrCreatePatient.mockResolvedValue('44444444-4444-4444-4444-444444444444');
  });

  it('allows an authorized admin of Amal center to create and link a patient', async () => {
    mocks.authorize.mockResolvedValue({
      authorized: true,
      user: { id: 'amal-owner-user' },
      role: 'admin',
    });
    mocks.requestQuery.maybeSingle.mockResolvedValue({
      data: {
        id: REQUEST_ID,
        clinic_id: CENTER_A,
        patient_id: null,
        patient_id_center: null,
        patient_ref: 'مريض مركز أمل',
        status: 'submitted',
      },
    });

    const response = await POST(request(CENTER_A), {
      params: Promise.resolve({ requestId: REQUEST_ID }),
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      data: {
        patient_id: '44444444-4444-4444-4444-444444444444',
        linked: true,
      },
    });
  });

  it('does not allow a member of another center to access the Amal request', async () => {
    mocks.authorize.mockResolvedValue({ authorized: false, status: 403 });

    const response = await POST(request(CENTER_B), {
      params: Promise.resolve({ requestId: REQUEST_ID }),
    });

    expect(response.status).toBe(403);
    expect(mocks.findOrCreatePatient).not.toHaveBeenCalled();
  });
});
