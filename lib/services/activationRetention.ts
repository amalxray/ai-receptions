import { supabaseAdmin } from '@/lib/supabase/admin';

export type ActivationStageKey =
  | 'clinic_registered'
  | 'clinic_setup_completed'
  | 'ai_reception_enabled'
  | 'first_patient_conversation'
  | 'first_booking_created';

export type GrowthMilestoneEventRow = {
  clinicId: string;
  eventType: ActivationStageKey;
  createdAt: string;
};

export type GrowthMilestoneFunnelStage = {
  key: ActivationStageKey;
  count: number;
  rate: number;
  notObserved: number;
  conversionFromPrevious: number | null;
  notObservedFromPrevious: number | null;
};

export type GrowthMilestoneHistory = {
  totalClinicRecords: number;
  registrationsWithEvent: number;
  clinicsWithoutRegistrationEvent: number;
  milestoneClinicsWithoutRegistrationEvent: number;
};

export type ActivationRetentionClinic = {
  id: string;
  registeredAt: string;
  setupCompleted: boolean;
  aiReceptionEnabled: boolean;
  firstPatientConversationAt: string | null;
  firstBookingCreatedAt: string | null;
  activityAt: string[];
  acquisition: {
    source: string | null;
    utmSource: string | null;
    utmCampaign: string | null;
    utmContent: string | null;
  } | null;
};

export type ActivationRetentionSummary = Omit<ReturnType<typeof buildActivationRetentionSummary>, 'stages'> & {
  stages: GrowthMilestoneFunnelStage[];
  milestoneHistory: GrowthMilestoneHistory;
  institutionSegments: InstitutionSegmentSummary;
};

export type InstitutionSubscriptionSnapshot = {
  clinicId: string;
  planId: string | null;
  status: string | null;
  billingStatus: string | null;
  trialEnd: string | null;
  stripeSubscriptionId: string | null;
  stripeCheckoutSessionId: string | null;
  hasVerifiedPaidEvent: boolean;
  hasTrialStartedEvent: boolean;
};

export type InstitutionSegmentSummary = {
  totalInstitutions: number;
  operationalInstitutions: number;
  trialInstitutions: number;
  payingCustomers: number;
  awaitingPayment: number;
  paymentUnverified: number;
  trialToPaidConversions: number;
  trialToPaidCohortSize: number;
  trialToPaidConversionRate: number | null;
  trialHistoryCoverage: 'recorded' | 'partial' | 'missing';
  payingCustomersWithoutRecordedTrialHistory: number;
};

const INACTIVE_AFTER_DAYS = 30;
const RETURN_AFTER_DAYS = 7;
const PAGE_SIZE = 1000;
export const GROWTH_MILESTONE_EVENT_TYPES: ActivationStageKey[] = [
  'clinic_registered',
  'clinic_setup_completed',
  'ai_reception_enabled',
  'first_patient_conversation',
  'first_booking_created',
];

// Verified by the current clinics table lookup; operational classification is
// intentionally ID-based and independent from names, activity, and payment.
export const AMAL_X_RAY_CENTER_CLINIC_ID = '14f6ad3a-f9bf-4108-a809-7e96ad3e2bf5';
export const OPERATIONAL_CLINIC_IDS = new Set([AMAL_X_RAY_CENTER_CLINIC_ID]);
const PAID_PLAN_IDS = new Set([
  'basic', 'advanced', 'center',
  'basic_yearly', 'advanced_yearly', 'center_yearly',
  'growth', 'pro', 'founding',
]);

export function buildInstitutionSegmentSummary(
  clinicIds: string[],
  subscriptions: InstitutionSubscriptionSnapshot[],
  operationalClinicIds: ReadonlySet<string> = OPERATIONAL_CLINIC_IDS,
  now = new Date(),
): InstitutionSegmentSummary {
  const activeClinicIds = new Set(clinicIds);
  const latestSubscription = new Map<string, InstitutionSubscriptionSnapshot>();
  for (const subscription of subscriptions) {
    if (activeClinicIds.has(subscription.clinicId)) latestSubscription.set(subscription.clinicId, subscription);
  }

  let trialInstitutions = 0;
  let payingCustomers = 0;
  let awaitingPayment = 0;
  let paymentUnverified = 0;
  let trialToPaidConversions = 0;
  let trialToPaidCohortSize = 0;
  let currentTrialWithoutStartEvent = 0;
  let payingCustomersWithoutRecordedTrialHistory = 0;
  for (const clinicId of Array.from(activeClinicIds)) {
    if (clinicId === AMAL_X_RAY_CENTER_CLINIC_ID) continue;
    const subscription = latestSubscription.get(clinicId);
    if (!subscription) continue;
    const status = (subscription.status ?? '').toLowerCase();
    const billingStatus = (subscription.billingStatus ?? '').toLowerCase();
    const planId = (subscription.planId ?? '').toLowerCase();
    const isTrial = status === 'trialing' || status === 'free_trial' || planId === 'free_trial' || billingStatus === 'trial';
    const paidPlan = PAID_PLAN_IDS.has(planId);
    const paidBillingPeriod = billingStatus === 'monthly' || billingStatus === 'yearly';
    const paidEvidence = subscription.hasVerifiedPaidEvent;
    const isPaying = !isTrial && status === 'active' && paidPlan && paidBillingPeriod && paidEvidence;

    if (isTrial) {
      trialInstitutions += 1;
      // A current trial subscription is a known trial-cohort institution even
      // when no historical trial_started event was captured.
      trialToPaidCohortSize += 1;
      if (!subscription.hasTrialStartedEvent) currentTrialWithoutStartEvent += 1;
    }
    if (status === 'unpaid' && paidPlan) awaitingPayment += 1;
    if (!isTrial && status === 'active' && paidPlan && paidBillingPeriod && !paidEvidence) paymentUnverified += 1;
    if (isPaying) {
      payingCustomers += 1;
      const hasTrialHistory = Boolean(subscription.trialEnd || subscription.hasTrialStartedEvent);
      if (hasTrialHistory) {
        trialToPaidCohortSize += 1;
        trialToPaidConversions += 1;
      } else {
        payingCustomersWithoutRecordedTrialHistory += 1;
      }
    } else if (subscription.hasTrialStartedEvent) {
      const trialEndTime = subscription.trialEnd ? Date.parse(subscription.trialEnd) : NaN;
      const trialCompleted = !isTrial || (Number.isFinite(trialEndTime) && trialEndTime <= now.getTime());
      if (trialCompleted) trialToPaidCohortSize += 1;
    }
  }

  const trialHistoryCoverage: InstitutionSegmentSummary['trialHistoryCoverage'] = trialToPaidCohortSize === 0
    ? 'missing'
    : currentTrialWithoutStartEvent > 0 || payingCustomersWithoutRecordedTrialHistory > 0
      ? 'partial'
      : 'recorded';
  return {
    totalInstitutions: activeClinicIds.size,
    operationalInstitutions: Array.from(operationalClinicIds).filter((id) => activeClinicIds.has(id)).length,
    trialInstitutions,
    payingCustomers,
    awaitingPayment,
    paymentUnverified,
    trialToPaidConversions,
    trialToPaidCohortSize,
    trialToPaidConversionRate: trialToPaidCohortSize
      ? Math.round((trialToPaidConversions / trialToPaidCohortSize) * 1000) / 10
      : null,
    trialHistoryCoverage,
    payingCustomersWithoutRecordedTrialHistory,
  };
}

export function buildGrowthMilestoneFunnel(
  clinicIds: string[],
  totalClinicRecords: number,
  eventRows: GrowthMilestoneEventRow[],
) {
  const activeClinicIds = new Set(clinicIds);
  const eventTimes = new Map<string, Partial<Record<ActivationStageKey, string>>>();
  const clinicsWithAnyNonRegistrationMilestone = new Set<string>();

  for (const event of eventRows) {
    if (!activeClinicIds.has(event.clinicId) || !GROWTH_MILESTONE_EVENT_TYPES.includes(event.eventType)) continue;
    if (event.eventType !== 'clinic_registered') clinicsWithAnyNonRegistrationMilestone.add(event.clinicId);
    const clinicEvents = eventTimes.get(event.clinicId) ?? {};
    const previousAt = clinicEvents[event.eventType];
    if (!previousAt || Date.parse(event.createdAt) < Date.parse(previousAt)) {
      clinicEvents[event.eventType] = event.createdAt;
      eventTimes.set(event.clinicId, clinicEvents);
    }
  }

  const registeredClinicIds = new Set<string>();
  for (const [clinicId, events] of Array.from(eventTimes.entries())) {
    if (events.clinic_registered) registeredClinicIds.add(clinicId);
  }
  const stages = GROWTH_MILESTONE_EVENT_TYPES.map((key, index) => {
    const count = Array.from(registeredClinicIds).filter((clinicId) => eventTimes.get(clinicId)?.[key]).length;
    const previousKey = index > 0 ? GROWTH_MILESTONE_EVENT_TYPES[index - 1] : null;
    const previousClinicIds = previousKey
      ? Array.from(registeredClinicIds).filter((clinicId) => eventTimes.get(clinicId)?.[previousKey])
      : [];
    const orderedTransitions = previousKey
      ? previousClinicIds.filter((clinicId) => {
        const previousAt = eventTimes.get(clinicId)?.[previousKey];
        const currentAt = eventTimes.get(clinicId)?.[key];
        return Boolean(previousAt && currentAt && Date.parse(currentAt) >= Date.parse(previousAt));
      }).length
      : null;

    return {
      key,
      count,
      rate: registeredClinicIds.size ? Math.round((count / registeredClinicIds.size) * 1000) / 10 : 0,
      notObserved: Math.max(0, registeredClinicIds.size - count),
      conversionFromPrevious: previousKey
        ? previousClinicIds.length ? Math.round(((orderedTransitions ?? 0) / previousClinicIds.length) * 1000) / 10 : 0
        : null,
      notObservedFromPrevious: previousKey
        ? Math.max(0, previousClinicIds.length - (orderedTransitions ?? 0))
        : null,
    };
  });

  return {
    stages,
    history: {
      totalClinicRecords,
      registrationsWithEvent: registeredClinicIds.size,
      clinicsWithoutRegistrationEvent: Math.max(0, totalClinicRecords - registeredClinicIds.size),
      milestoneClinicsWithoutRegistrationEvent: Array.from(clinicsWithAnyNonRegistrationMilestone)
        .filter((clinicId) => !registeredClinicIds.has(clinicId)).length,
    },
  };
}

export function buildActivationRetentionSummary(
  clinics: ActivationRetentionClinic[],
  now = new Date(),
) {
  const total = clinics.length;
  const stagePredicates: Array<{ key: ActivationStageKey; reached: (clinic: ActivationRetentionClinic) => boolean }> = [
    { key: 'clinic_registered', reached: () => true },
    { key: 'clinic_setup_completed', reached: (clinic) => clinic.setupCompleted },
    { key: 'ai_reception_enabled', reached: (clinic) => clinic.aiReceptionEnabled },
    { key: 'first_patient_conversation', reached: (clinic) => Boolean(clinic.firstPatientConversationAt) },
    { key: 'first_booking_created', reached: (clinic) => Boolean(clinic.firstBookingCreatedAt) },
  ];

  const stages = stagePredicates.map(({ key, reached }) => {
    const count = clinics.filter(reached).length;
    const currentIndex = stagePredicates.findIndex((stage) => stage.key === key);
    const previousReached = currentIndex > 0 ? stagePredicates[currentIndex - 1].reached : null;
    const previousCount = previousReached ? clinics.filter(previousReached).length : null;
    const alsoReachedFromPrevious = previousReached
      ? clinics.filter((clinic) => previousReached(clinic) && reached(clinic)).length
      : null;
    return {
      key,
      count,
      rate: total ? Math.round((count / total) * 1000) / 10 : 0,
      notReached: Math.max(0, total - count),
      conversionFromPrevious: previousCount === null
        ? null
        : previousCount ? Math.round(((alsoReachedFromPrevious ?? 0) / previousCount) * 1000) / 10 : 0,
      leakageFromPrevious: previousCount === null ? null : Math.max(0, previousCount - (alsoReachedFromPrevious ?? 0)),
    };
  });

  const returnCutoffOffset = RETURN_AFTER_DAYS * 24 * 60 * 60 * 1000;
  const inactiveCutoff = now.getTime() - INACTIVE_AFTER_DAYS * 24 * 60 * 60 * 1000;
  const returnEligible = clinics.filter((clinic) => Date.parse(clinic.registeredAt) <= now.getTime() - returnCutoffOffset);
  const inactiveEligible = clinics.filter((clinic) => Date.parse(clinic.registeredAt) <= inactiveCutoff);
  const returned = returnEligible.filter((clinic) => {
    const registeredAt = Date.parse(clinic.registeredAt);
    return clinic.activityAt.some((value) => Date.parse(value) >= registeredAt + returnCutoffOffset);
  }).length;
  const inactive = inactiveEligible.filter((clinic) => {
    const latestActivity = clinic.activityAt.reduce((latest, value) => Math.max(latest, Date.parse(value) || 0), 0);
    return latestActivity < inactiveCutoff;
  }).length;

  const sourceCounts = new Map<string, {
    source: string;
    utmSource: string | null;
    utmCampaign: string | null;
    utmContent: string | null;
    clinics: number;
  }>();
  for (const clinic of clinics) {
    if (!clinic.acquisition) continue;
    const attribution = clinic.acquisition;
    const source = attribution.source || attribution.utmSource || 'unknown';
    const key = [source, attribution.utmSource, attribution.utmCampaign, attribution.utmContent].join('|');
    const current = sourceCounts.get(key) ?? {
      source,
      utmSource: attribution.utmSource,
      utmCampaign: attribution.utmCampaign,
      utmContent: attribution.utmContent,
      clinics: 0,
    };
    current.clinics += 1;
    sourceCounts.set(key, current);
  }

  return {
    definition: {
      returnedAfterDays: RETURN_AFTER_DAYS,
      inactiveAfterDays: INACTIVE_AFTER_DAYS,
      returnEligible: returnEligible.length,
      inactiveEligible: inactiveEligible.length,
    },
    stages,
    retention: {
      returned,
      returnedRate: returnEligible.length ? Math.round((returned / returnEligible.length) * 1000) / 10 : 0,
      inactive,
      inactiveRate: inactiveEligible.length ? Math.round((inactive / inactiveEligible.length) * 1000) / 10 : 0,
    },
    acquisitionSources: Array.from(sourceCounts.values())
      .sort((left, right) => right.clinics - left.clinics)
      .slice(0, 8),
  };
}

type Row = Record<string, unknown>;

async function readAllRows(
  table: string,
  columns: string,
  filter?: (query: any) => any,
  orderColumns: string[] = ['id'],
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    let query = supabaseAdmin.from(table).select(columns);
    if (filter) query = filter(query);
    for (const column of orderColumns) query = query.order(column, { ascending: true });
    const { data, error } = await query.range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    const page = (data ?? []) as unknown as Row[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

export async function getActivationRetentionSummary(now = new Date()): Promise<ActivationRetentionSummary> {
  const [clinicRows, providerRows, serviceRows, scheduleRows, assignmentRows, aiSettingsRows, conversationRows, appointmentRows, subscriptionRows, acquisitionRows, milestoneRows] = await Promise.all([
    readAllRows('clinics', 'id, created_at, name, phone, address', (query) => query.is('deleted_at', null)),
    readAllRows('providers', 'id, clinic_id', (query) => query.is('deleted_at', null)),
    readAllRows('clinic_services', 'id, clinic_id, active', (query) => query.is('deleted_at', null).eq('active', true)),
    readAllRows('provider_schedules', 'clinic_id, provider_id', (query) => query.eq('enabled', true), ['clinic_id', 'provider_id', 'weekday']),
    readAllRows('provider_services', 'clinic_id, provider_id, service_id').catch(() => []),
    readAllRows('clinic_ai_settings', 'clinic_id', (query) => query.is('deleted_at', null)),
    readAllRows('conversations', 'clinic_id, session_id, created_at, updated_at', (query) => query.is('deleted_at', null)),
    readAllRows('appointments', 'clinic_id, created_at, updated_at', (query) => query.is('deleted_at', null)),
    readAllRows('subscriptions', 'clinic_id, plan_id, status, billing_status, trial_end, stripe_subscription_id, stripe_checkout_session_id, created_at', (query) => query.is('deleted_at', null), ['clinic_id', 'created_at']),
    readAllRows('growth_acquisition_events', 'source_key, event_type, source, utm_source, utm_campaign, utm_content, metadata', (query) => query.in('event_type', ['registration_completed', 'trial_started', 'paid_subscription'])).catch(() => []),
    readAllRows('ai_events', 'clinic_id, event_type, created_at', (query) => query.in('event_type', GROWTH_MILESTONE_EVENT_TYPES)),
  ]);

  const activeProviders = new Map<string, Set<string>>();
  const activeServices = new Map<string, Set<string>>();
  for (const row of providerRows) {
    const clinicId = stringValue(row.clinic_id);
    const id = stringValue(row.id);
    if (clinicId && id) (activeProviders.get(clinicId) ?? activeProviders.set(clinicId, new Set()).get(clinicId)!).add(id);
  }
  for (const row of serviceRows) {
    const clinicId = stringValue(row.clinic_id);
    const id = stringValue(row.id);
    if (clinicId && id) (activeServices.get(clinicId) ?? activeServices.set(clinicId, new Set()).get(clinicId)!).add(id);
  }

  const schedulesByClinic = new Map<string, Set<string>>();
  for (const row of scheduleRows) {
    const clinicId = stringValue(row.clinic_id);
    const providerId = stringValue(row.provider_id);
    if (clinicId && providerId) (schedulesByClinic.get(clinicId) ?? schedulesByClinic.set(clinicId, new Set()).get(clinicId)!).add(providerId);
  }
  const assignmentsByClinic = new Map<string, Array<{ providerId: string; serviceId: string }>>();
  for (const row of assignmentRows) {
    const clinicId = stringValue(row.clinic_id);
    const providerId = stringValue(row.provider_id);
    const serviceId = stringValue(row.service_id);
    if (clinicId && providerId && serviceId) {
      const current = assignmentsByClinic.get(clinicId) ?? [];
      current.push({ providerId, serviceId });
      assignmentsByClinic.set(clinicId, current);
    }
  }

  const aiEnabled = new Set(aiSettingsRows.map((row) => stringValue(row.clinic_id)).filter((id): id is string => Boolean(id)));
  const firstConversation = new Map<string, string>();
  const activity = new Map<string, string[]>();
  for (const row of conversationRows) {
    const clinicId = stringValue(row.clinic_id);
    const sessionId = stringValue(row.session_id);
    const createdAt = stringValue(row.created_at);
    if (!clinicId || !createdAt) continue;
    const timestamps = activity.get(clinicId) ?? [];
    timestamps.push(createdAt);
    if (stringValue(row.updated_at)) timestamps.push(stringValue(row.updated_at)!);
    activity.set(clinicId, timestamps);
    if (sessionId?.startsWith('public:')) {
      aiEnabled.add(clinicId);
      const current = firstConversation.get(clinicId);
      if (!current || Date.parse(createdAt) < Date.parse(current)) firstConversation.set(clinicId, createdAt);
    }
  }

  const firstBooking = new Map<string, string>();
  for (const row of appointmentRows) {
    const clinicId = stringValue(row.clinic_id);
    const createdAt = stringValue(row.created_at);
    if (!clinicId || !createdAt) continue;
    const timestamps = activity.get(clinicId) ?? [];
    timestamps.push(createdAt);
    if (stringValue(row.updated_at)) timestamps.push(stringValue(row.updated_at)!);
    activity.set(clinicId, timestamps);
    const current = firstBooking.get(clinicId);
    if (!current || Date.parse(createdAt) < Date.parse(current)) firstBooking.set(clinicId, createdAt);
  }

  const acquisitionByClinic = new Map<string, ActivationRetentionClinic['acquisition']>();
  const trialStartedClinicIds = new Set<string>();
  const verifiedPaidCheckoutSessions = new Set<string>();
  const verifiedPaidClinicIds = new Set<string>();
  for (const row of acquisitionRows) {
    const eventType = stringValue(row.event_type);
    const key = stringValue(row.source_key);
    if (eventType === 'trial_started' && key?.startsWith('trial_started:')) {
      trialStartedClinicIds.add(key.slice('trial_started:'.length));
      continue;
    }
    if (eventType === 'paid_subscription' && key?.startsWith('paid_subscription:')) {
      verifiedPaidCheckoutSessions.add(key.slice('paid_subscription:'.length));
      const metadata = row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
        ? row.metadata as Record<string, unknown>
        : {};
      if (typeof metadata.clinic_id === 'string') verifiedPaidClinicIds.add(metadata.clinic_id);
      continue;
    }
    if (eventType !== 'registration_completed') continue;
    const clinicId = key?.startsWith('registration_completed:') ? key.slice('registration_completed:'.length) : null;
    if (!clinicId) continue;
    acquisitionByClinic.set(clinicId, {
      source: stringValue(row.source),
      utmSource: stringValue(row.utm_source),
      utmCampaign: stringValue(row.utm_campaign),
      utmContent: stringValue(row.utm_content),
    });
  }

  const records = clinicRows.flatMap((row) => {
    const id = stringValue(row.id);
    const registeredAt = stringValue(row.created_at);
    if (!id || !registeredAt) return [];
    const providers = activeProviders.get(id) ?? new Set<string>();
    const services = activeServices.get(id) ?? new Set<string>();
    const clinicAssignments = assignmentsByClinic.get(id) ?? [];
    const assigned = clinicAssignments.length === 0 || clinicAssignments.some((assignment) => (
      providers.has(assignment.providerId) && services.has(assignment.serviceId)
    ));
    const hasSchedule = Array.from(schedulesByClinic.get(id) ?? []).some((providerId) => providers.has(providerId));
    const setupCompleted = Boolean(row.name && row.phone && row.address && providers.size && services.size && hasSchedule && assigned);
    return [{
      id,
      registeredAt,
      setupCompleted,
      aiReceptionEnabled: aiEnabled.has(id),
      firstPatientConversationAt: firstConversation.get(id) ?? null,
      firstBookingCreatedAt: firstBooking.get(id) ?? null,
      activityAt: activity.get(id) ?? [],
      acquisition: acquisitionByClinic.get(id) ?? null,
    }];
  });

  const activeClinicIds = records.map((clinic) => clinic.id);
  const milestoneEventRows: GrowthMilestoneEventRow[] = milestoneRows.flatMap((row) => {
    const clinicId = stringValue(row.clinic_id);
    const rawEventType = stringValue(row.event_type);
    const createdAt = stringValue(row.created_at);
    if (!clinicId || !rawEventType || !createdAt) return [];
    if (!GROWTH_MILESTONE_EVENT_TYPES.includes(rawEventType as ActivationStageKey)) return [];
    return [{ clinicId, eventType: rawEventType as ActivationStageKey, createdAt }];
  });
  const funnel = buildGrowthMilestoneFunnel(activeClinicIds, records.length, milestoneEventRows);
  const summary = buildActivationRetentionSummary(records, now);
  const subscriptionByClinic = new Map<string, InstitutionSubscriptionSnapshot>();
  for (const row of subscriptionRows) {
    const clinicId = stringValue(row.clinic_id);
    if (!clinicId || !activeClinicIds.includes(clinicId)) continue;
    const checkoutSessionId = stringValue(row.stripe_checkout_session_id);
    subscriptionByClinic.set(clinicId, {
      clinicId,
      planId: stringValue(row.plan_id),
      status: stringValue(row.status),
      billingStatus: stringValue(row.billing_status),
      trialEnd: stringValue(row.trial_end),
      stripeSubscriptionId: stringValue(row.stripe_subscription_id),
      stripeCheckoutSessionId: checkoutSessionId,
      hasVerifiedPaidEvent: verifiedPaidClinicIds.has(clinicId)
        || Boolean(checkoutSessionId && verifiedPaidCheckoutSessions.has(checkoutSessionId)),
      hasTrialStartedEvent: trialStartedClinicIds.has(clinicId),
    });
  }
  const institutionSegments = buildInstitutionSegmentSummary(
    activeClinicIds,
    Array.from(subscriptionByClinic.values()),
  );
  return {
    ...summary,
    stages: funnel.stages,
    milestoneHistory: funnel.history,
    institutionSegments,
  };
}
