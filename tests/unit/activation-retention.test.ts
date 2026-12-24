import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: mocks.from } }));

import {
  AMAL_X_RAY_CENTER_CLINIC_ID,
  buildActivationRetentionSummary,
  buildGrowthMilestoneFunnel,
  buildInstitutionSegmentSummary,
  getActivationRetentionSummary,
} from '@/lib/services/activationRetention';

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

describe('institution commercial segmentation', () => {
  it('uses the database ID for the operational institution and never counts trial/unpaid/unverified rows as paid', () => {
    const trialId = 'trial-clinic';
    const unpaidId = 'unpaid-clinic';
    const unverifiedActiveId = 'unverified-active-clinic';
    const convertedId = 'converted-clinic';
    const summary = buildInstitutionSegmentSummary([
      AMAL_X_RAY_CENTER_CLINIC_ID,
      trialId,
      unpaidId,
      unverifiedActiveId,
      convertedId,
    ], [
      {
        clinicId: AMAL_X_RAY_CENTER_CLINIC_ID,
        planId: 'center_yearly',
        status: 'active',
        billingStatus: 'yearly',
        trialEnd: null,
        stripeSubscriptionId: 'stripe-sub-1',
        stripeCheckoutSessionId: 'checkout-1',
        hasVerifiedPaidEvent: false,
        hasTrialStartedEvent: false,
      },
      {
        clinicId: trialId,
        planId: 'free_trial',
        status: 'active',
        billingStatus: 'trial',
        trialEnd: '2027-01-15T00:00:00Z',
        stripeSubscriptionId: null,
        stripeCheckoutSessionId: null,
        hasVerifiedPaidEvent: false,
        hasTrialStartedEvent: false,
      },
      {
        clinicId: unpaidId,
        planId: 'basic',
        status: 'unpaid',
        billingStatus: 'monthly',
        trialEnd: null,
        stripeSubscriptionId: null,
        stripeCheckoutSessionId: 'checkout-pending',
        hasVerifiedPaidEvent: false,
        hasTrialStartedEvent: false,
      },
      {
        clinicId: unverifiedActiveId,
        planId: 'founding',
        status: 'active',
        billingStatus: 'yearly',
        trialEnd: null,
        stripeSubscriptionId: 'stripe-sub-unverified',
        stripeCheckoutSessionId: null,
        hasVerifiedPaidEvent: false,
        hasTrialStartedEvent: false,
      },
      {
        clinicId: convertedId,
        planId: 'advanced',
        status: 'active',
        billingStatus: 'monthly',
        trialEnd: '2026-12-01T00:00:00Z',
        stripeSubscriptionId: 'stripe-sub-2',
        stripeCheckoutSessionId: 'checkout-paid',
        hasVerifiedPaidEvent: true,
        hasTrialStartedEvent: true,
      },
    ]);

    expect(summary).toEqual({
      totalInstitutions: 5,
      operationalInstitutions: 1,
      trialInstitutions: 1,
      payingCustomers: 1,
      awaitingPayment: 1,
      paymentUnverified: 1,
      trialToPaidConversions: 1,
      trialToPaidCohortSize: 2,
      trialToPaidConversionRate: 50,
      trialHistoryCoverage: 'partial',
      payingCustomersWithoutRecordedTrialHistory: 0,
    });
  });

  it('keeps unpaid and active-without-processor-evidence separate from the trial and paid counts', () => {
    const summary = buildInstitutionSegmentSummary([
      AMAL_X_RAY_CENTER_CLINIC_ID,
      'trial-clinic',
      'unpaid-clinic',
      'manual-active-clinic',
    ], [
      {
        clinicId: AMAL_X_RAY_CENTER_CLINIC_ID,
        planId: 'center_yearly', status: 'active', billingStatus: 'yearly', trialEnd: null,
        stripeSubscriptionId: 'stripe-sub', stripeCheckoutSessionId: 'checkout',
        hasVerifiedPaidEvent: false, hasTrialStartedEvent: false,
      },
      {
        clinicId: 'trial-clinic',
        planId: 'free_trial', status: 'active', billingStatus: 'trial', trialEnd: '2027-01-01T00:00:00Z',
        stripeSubscriptionId: null, stripeCheckoutSessionId: null,
        hasVerifiedPaidEvent: false, hasTrialStartedEvent: false,
      },
      {
        clinicId: 'unpaid-clinic',
        planId: 'basic', status: 'unpaid', billingStatus: 'monthly', trialEnd: null,
        stripeSubscriptionId: null, stripeCheckoutSessionId: 'pending',
        hasVerifiedPaidEvent: false, hasTrialStartedEvent: false,
      },
      {
        clinicId: 'manual-active-clinic',
        planId: 'founding', status: 'active', billingStatus: 'yearly', trialEnd: null,
        stripeSubscriptionId: null, stripeCheckoutSessionId: 'checkout-without-payment-proof',
        hasVerifiedPaidEvent: false, hasTrialStartedEvent: false,
      },
    ], new Set([AMAL_X_RAY_CENTER_CLINIC_ID]));

    expect(summary).toMatchObject({
      totalInstitutions: 4,
      operationalInstitutions: 1,
      trialInstitutions: 1,
      payingCustomers: 0,
      awaitingPayment: 1,
      paymentUnverified: 1,
      trialToPaidConversions: 0,
      trialToPaidCohortSize: 1,
      trialToPaidConversionRate: 0,
      trialHistoryCoverage: 'partial',
    });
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
      clinics: [{ id: AMAL_X_RAY_CENTER_CLINIC_ID, created_at: '2026-12-01T00:00:00Z', name: 'Clinic', phone: null, address: null }],
      subscriptions: [{
        clinic_id: AMAL_X_RAY_CENTER_CLINIC_ID,
        plan_id: 'center_yearly',
        status: 'active',
        billing_status: 'yearly',
        trial_end: null,
        stripe_subscription_id: 'stripe-sub-1',
        stripe_checkout_session_id: 'checkout-1',
        created_at: '2026-12-01T00:00:00Z',
      }],
      growth_acquisition_events: [{ source_key: 'paid_subscription:checkout-1', event_type: 'paid_subscription' }],
      ai_events: [
        { clinic_id: AMAL_X_RAY_CENTER_CLINIC_ID, event_type: 'clinic_registered', created_at: '2026-12-01T00:00:00Z' },
        { clinic_id: AMAL_X_RAY_CENTER_CLINIC_ID, event_type: 'clinic_registered', created_at: '2026-12-01T00:00:00Z' },
        { clinic_id: AMAL_X_RAY_CENTER_CLINIC_ID, event_type: 'clinic_setup_completed', created_at: '2026-12-02T00:00:00Z' },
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
    expect(summary.institutionSegments).toMatchObject({
      totalInstitutions: 1,
      operationalInstitutions: 1,
      trialInstitutions: 0,
      payingCustomers: 0,
    });
  });

  it('uses paid_subscription metadata clinic_id as verified Lahza payment evidence', async () => {
    const clinicId = 'paid-clinic';
    const tableRows: Record<string, unknown[]> = {
      clinics: [{ id: clinicId, created_at: '2026-12-01T00:00:00Z', name: 'Clinic', phone: null, address: null }],
      subscriptions: [{
        clinic_id: clinicId,
        plan_id: 'advanced',
        status: 'active',
        billing_status: 'monthly',
        trial_end: null,
        stripe_subscription_id: null,
        stripe_checkout_session_id: null,
        created_at: '2026-12-01T00:00:00Z',
      }],
      growth_acquisition_events: [{
        source_key: 'paid_subscription:lahza-ref',
        event_type: 'paid_subscription',
        metadata: { clinic_id: clinicId, verified: true },
      }],
    };
    mocks.from.mockImplementation((table: string) => {
      const query: Record<string, any> = {};
      for (const method of ['select', 'eq', 'is', 'in', 'order']) query[method] = vi.fn(() => query);
      query.range = vi.fn(async () => ({ data: tableRows[table] ?? [], error: null }));
      return query;
    });

    const summary = await getActivationRetentionSummary(new Date('2026-12-24T00:00:00Z'));

    expect(summary.institutionSegments).toMatchObject({
      totalInstitutions: 1,
      payingCustomers: 1,
      paymentUnverified: 0,
      trialToPaidConversions: 0,
      trialToPaidCohortSize: 0,
      trialToPaidConversionRate: null,
    });
  });
});
