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
  payload?: unknown;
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
  const [clinicRows, providerRows, serviceRows, scheduleRows, assignmentRows, aiSettingsRows, conversationRows, appointmentRows, acquisitionRows, milestoneRows] = await Promise.all([
    readAllRows('clinics', 'id, created_at, name, phone, address, settings', (query) => query.is('deleted_at', null)),
    readAllRows('providers', 'id, clinic_id', (query) => query.is('deleted_at', null)),
    readAllRows('clinic_services', 'id, clinic_id, active', (query) => query.is('deleted_at', null).eq('active', true)),
    readAllRows('provider_schedules', 'clinic_id, provider_id', (query) => query.eq('enabled', true), ['clinic_id', 'provider_id', 'weekday']),
    readAllRows('provider_services', 'clinic_id, provider_id, service_id').catch(() => []),
    readAllRows('clinic_ai_settings', 'clinic_id', (query) => query.is('deleted_at', null)),
    readAllRows('conversations', 'clinic_id, session_id, created_at, updated_at', (query) => query.is('deleted_at', null)),
    readAllRows('appointments', 'clinic_id, created_at, updated_at', (query) => query.is('deleted_at', null)),
    readAllRows('growth_acquisition_events', 'source_key, source, utm_source, utm_campaign, utm_content', (query) => query.eq('event_type', 'registration_completed')).catch(() => []),
    readAllRows('ai_events', 'clinic_id, event_type, created_at, payload', (query) => query.in('event_type', GROWTH_MILESTONE_EVENT_TYPES)),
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
  for (const row of clinicRows) {
    const clinicId = stringValue(row.id);
    const settings = row.settings && typeof row.settings === 'object' ? row.settings as Record<string, unknown> : null;
    const attribution = settings?.growth_attribution && typeof settings.growth_attribution === 'object'
      ? settings.growth_attribution as Record<string, unknown>
      : null;
    if (!clinicId || !attribution) continue;
    acquisitionByClinic.set(clinicId, {
      source: stringValue(attribution.source),
      utmSource: stringValue(attribution.utm_source),
      utmCampaign: stringValue(attribution.utm_campaign),
      utmContent: stringValue(attribution.utm_content),
    });
  }
  for (const row of acquisitionRows) {
    const key = stringValue(row.source_key);
    const clinicId = key?.startsWith('registration_completed:') ? key.slice('registration_completed:'.length) : null;
    if (!clinicId) continue;
    acquisitionByClinic.set(clinicId, {
      source: stringValue(row.source),
      utmSource: stringValue(row.utm_source),
      utmCampaign: stringValue(row.utm_campaign),
      utmContent: stringValue(row.utm_content),
    });
  }
  for (const row of milestoneRows) {
    if (row.event_type !== 'clinic_registered') continue;
    const clinicId = stringValue(row.clinic_id);
    const payload = row.payload && typeof row.payload === 'object' ? row.payload as Record<string, unknown> : null;
    if (!clinicId || !payload || acquisitionByClinic.has(clinicId)) continue;
    acquisitionByClinic.set(clinicId, {
      source: stringValue(payload.source),
      utmSource: stringValue(payload.utm_source),
      utmCampaign: stringValue(payload.utm_campaign),
      utmContent: stringValue(payload.utm_content),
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
    return [{ clinicId, eventType: rawEventType as ActivationStageKey, createdAt, payload: row.payload }];
  });
  const funnel = buildGrowthMilestoneFunnel(activeClinicIds, records.length, milestoneEventRows);
  const summary = buildActivationRetentionSummary(records, now);
  return {
    ...summary,
    stages: funnel.stages,
    milestoneHistory: funnel.history,
  };
}
