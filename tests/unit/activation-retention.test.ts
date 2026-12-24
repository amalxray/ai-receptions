import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: mocks.from } }));

import { buildActivationRetentionSummary, buildGrowthMilestoneFunnel, getActivationRetentionSummary } from '@/lib/services/activationRetention';

describe('activation and retention summary', () => {
  it('reports distinct clinic stages, leakage, return, inactivity, and attribution without clinic identifiers', () => {
    const summary = buildActivationRetentionSummary([
      {
        id: 'clinic-a',
        registeredAt: '2026-10-01T00:00:00.000Z',
        setupCompleted: true,
        aiReceptionEnabled: true,
        firstPatientConversationAt: '2026-10-02T00:00:00.000Z',
        firstBookingCreatedAt: '2026-10-03T00:00:00.000Z',
        activityAt: ['2026-10-12T00:00:00.000Z', '2026-12-23T00:00:00.000Z'],
        acquisition: { source: 'website', utmSource: 'google', utmCampaign: 'launch', utmContent: null },
      },
      {
        id: 'clinic-b',
        registeredAt: '2026-10-01T00:00:00.000Z',
        setupCompleted: false,
        aiReceptionEnabled: false,
        firstPatientConversationAt: null,
        firstBookingCreatedAt: null,
        activityAt: [],
        acquisition: null,
      },
      {
        id: 'clinic-c',
        registeredAt: '2026-12-20T00:00:00.000Z',
        setupCompleted: true,
        aiReceptionEnabled: false,
        firstPatientConversationAt: null,
        firstBookingCreatedAt: null,
        activityAt: [],
        acquisition: null,
      },
      {
        id: 'clinic-d',
        registeredAt: '2026-10-01T00:00:00.000Z',
        setupCompleted: true,
        aiReceptionEnabled: true,
        firstPatientConversationAt: '2026-10-10T00:00:00.000Z',
        firstBookingCreatedAt: null,
        activityAt: ['2026-10-10T00:00:00.000Z'],
        acquisition: { source: 'website', utmSource: 'google', utmCampaign: 'launch', utmContent: null },
      },
    ], new Date('2026-12-24T00:00:00.000Z'));

    expect(summary.stages).toEqual([
      { key: 'clinic_registered', count: 4, rate: 100, notReached: 0, conversionFromPrevious: null, leakageFromPrevious: null },
      { key: 'clinic_setup_completed', count: 3, rate: 75, notReached: 1, conversionFromPrevious: 75, leakageFromPrevious: 1 },
      { key: 'ai_reception_enabled', count: 2, rate: 50, notReached: 2, conversionFromPrevious: 66.7, leakageFromPrevious: 1 },
      { key: 'first_patient_conversation', count: 2, rate: 50, notReached: 2, conversionFromPrevious: 100, leakageFromPrevious: 0 },
      { key: 'first_booking_created', count: 1, rate: 25, notReached: 3, conversionFromPrevious: 50, leakageFromPrevious: 1 },
    ]);
    expect(summary.retention).toEqual({ returned: 2, returnedRate: 66.7, inactive: 2, inactiveRate: 66.7 });
    expect(summary.definition.returnEligible).toBe(3);
    expect(summary.definition.inactiveEligible).toBe(3);
    expect(summary.acquisitionSources).toEqual([{
      source: 'website', utmSource: 'google', utmCampaign: 'launch', utmContent: null, clinics: 2,
    }]);
    expect(JSON.stringify(summary)).not.toContain('clinic-a');
    expect(JSON.stringify(summary)).not.toContain('clinic-b');
  });
});

describe('ai_events growth milestone funnel', () => {
  it('deduplicates clinics and reports missing history without treating it as failed activation', () => {
    const funnel = buildGrowthMilestoneFunnel(['clinic-a', 'clinic-b', 'clinic-c', 'clinic-d'], 4, [
      { clinicId: 'clinic-a', eventType: 'clinic_registered', createdAt: '2026-12-01T00:00:00Z' },
      { clinicId: 'clinic-a', eventType: 'clinic_registered', createdAt: '2026-12-01T00:00:00Z' },
      { clinicId: 'clinic-a', eventType: 'clinic_setup_completed', createdAt: '2026-12-02T00:00:00Z' },
      { clinicId: 'clinic-a', eventType: 'ai_reception_enabled', createdAt: '2026-12-03T00:00:00Z' },
      { clinicId: 'clinic-a', eventType: 'first_patient_conversation', createdAt: '2026-12-04T00:00:00Z' },
      { clinicId: 'clinic-a', eventType: 'first_booking_created', createdAt: '2026-12-05T00:00:00Z' },
      { clinicId: 'clinic-b', eventType: 'clinic_registered', createdAt: '2026-12-10T00:00:00Z' },
      { clinicId: 'clinic-c', eventType: 'clinic_setup_completed', createdAt: '2026-12-11T00:00:00Z' },
    ]);

    expect(funnel.stages.map(({ key, count, rate, notObserved }) => ({ key, count, rate, notObserved }))).toEqual([
      { key: 'clinic_registered', count: 2, rate: 100, notObserved: 0 },
      { key: 'clinic_setup_completed', count: 1, rate: 50, notObserved: 1 },
      { key: 'ai_reception_enabled', count: 1, rate: 50, notObserved: 1 },
      { key: 'first_patient_conversation', count: 1, rate: 50, notObserved: 1 },
      { key: 'first_booking_created', count: 1, rate: 50, notObserved: 1 },
    ]);
    expect(funnel.stages[4]).toMatchObject({ conversionFromPrevious: 100, notObservedFromPrevious: 0 });
    expect(funnel.history).toEqual({
      totalClinicRecords: 4,
      registrationsWithEvent: 2,
      clinicsWithoutRegistrationEvent: 2,
      milestoneClinicsWithoutRegistrationEvent: 1,
    });
  });

  it('loads persisted ai_events and deduplicates by clinic in the service summary', async () => {
    const tableRows: Record<string, unknown[]> = {
      clinics: [{ id: 'clinic-a', created_at: '2026-12-01T00:00:00Z', name: 'Clinic', phone: null, address: null }],
      ai_events: [
        { clinic_id: 'clinic-a', event_type: 'clinic_registered', created_at: '2026-12-01T00:00:00Z' },
        { clinic_id: 'clinic-a', event_type: 'clinic_registered', created_at: '2026-12-01T00:00:00Z' },
        { clinic_id: 'clinic-a', event_type: 'clinic_setup_completed', created_at: '2026-12-02T00:00:00Z' },
      ],
    };
    mocks.from.mockImplementation((table: string) => {
      const query: Record<string, any> = {};
      for (const method of ['select', 'eq', 'is', 'in', 'order']) query[method] = vi.fn(() => query);
      query.range = vi.fn(async () => ({ data: tableRows[table] ?? [], error: null }));
      return query;
    });

    const summary = await getActivationRetentionSummary(new Date('2026-12-24T00:00:00Z'));

    expect(mocks.from).toHaveBeenCalledWith('ai_events');
    expect(summary.stages[0]).toMatchObject({ key: 'clinic_registered', count: 1, rate: 100 });
    expect(summary.stages[1]).toMatchObject({ key: 'clinic_setup_completed', count: 1, rate: 100 });
    expect(summary.milestoneHistory).toMatchObject({
      totalClinicRecords: 1,
      registrationsWithEvent: 1,
      clinicsWithoutRegistrationEvent: 0,
    });
  });
});
