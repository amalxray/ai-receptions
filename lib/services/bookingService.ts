import { randomBytes, createHash } from 'crypto';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { normalizePhone, phoneLookupVariants } from '@/lib/utils/phone';
import { logEvent } from '@/lib/server/logging';
import { clinicLocalToInstant, normalizeTime, timeToMinutes } from './clinicClock';
import { createAppointmentReminders, cancelAppointmentReminders } from './reminderEngine';
import { sendBookingConfirmationEmail } from '@/lib/communications/email/bookingConfirmation';
import { checkSlotAvailability, suggestFreeSlots, isImagingService, isImagingServiceWithinHourlyCapacity, type ProviderSchedule, type ScheduledAppointment } from './scheduling';
import { channelsForNotificationType, filterEnabledChannels, getClinicCommunicationSettings } from '@/lib/communications/settings';
import { recordGrowthMilestoneEvent } from '@/lib/analytics/growthMilestoneEvents';

async function withBookingTiming<T>(stage: string, clinicId: string, conversationId: string | null, run: () => PromiseLike<T> | T): Promise<T> {
  const startedAt = Date.now();
  let outcome: 'ok' | 'error' = 'ok';
  try {
    return await run();
  } catch (error) {
    outcome = 'error';
    throw error;
  } finally {
    logEvent('[TIMING]', {
      stage: `booking.${stage}`,
      clinic_id: clinicId,
      conversation_id: conversationId,
      elapsed_ms: Date.now() - startedAt,
      outcome,
    });
  }
}

/**
 * `provider_schedules.shifts` (migration 20260827) holds EXTRA working periods
 * [{ start: "15:00", end: "20:00" }], while start_time/end_time stay
 * authoritative for shift #1. Returns the FULL window list so a split-shift day
 * offers afternoon/evening slots instead of only the first shift's morning —
 * the root cause of the "9:00 only" symptom. Empty array → the engine falls back
 * to start→end, so clinics without `shifts` behave exactly as before.
 */
function schedulePeriods(row: {
  start_time?: string | null;
  end_time?: string | null;
  shifts?: unknown;
}): Array<{ start: string; end: string }> {
  const periods: Array<{ start: string; end: string }> = [];
  const start = normalizeTime(row.start_time);
  const end = normalizeTime(row.end_time);
  if (start && end && timeToMinutes(end) > timeToMinutes(start)) periods.push({ start, end });
  if (Array.isArray(row.shifts)) {
    for (const entry of row.shifts) {
      if (!entry || typeof entry !== 'object') continue;
      const record = entry as Record<string, unknown>;
      const shiftStart = normalizeTime(record.start ?? record.start_time);
      const shiftEnd = normalizeTime(record.end ?? record.end_time);
      if (!shiftStart || !shiftEnd || timeToMinutes(shiftEnd) <= timeToMinutes(shiftStart)) continue;
      periods.push({ start: shiftStart, end: shiftEnd });
    }
  }
  return periods.sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
}

/**
 * Loads a provider's schedule for a given clinic from the database.
 * Returns null if the provider does not belong to the clinic.
 */
export async function loadProviderSchedule(clinicId: string, providerId: string): Promise<ProviderSchedule | null> {
  // These are independent clinic-scoped reads. Running them together removes
  // two database round-trips from every availability lookup.
  const [providerResult, scheduleResult, vacationResult] = await Promise.all([
    supabaseAdmin
      .from('providers')
      .select('id, name')
      .eq('id', providerId)
      .eq('clinic_id', clinicId)
      .is('deleted_at', null)
      .single(),
    supabaseAdmin
      .from('provider_schedules')
      .select('*')
      .eq('clinic_id', clinicId)
      .eq('provider_id', providerId),
    supabaseAdmin
      .from('provider_vacations')
      .select('vacation_date')
      .eq('clinic_id', clinicId)
      .eq('provider_id', providerId),
  ]);

  if (providerResult.error || !providerResult.data) return null;
  if (scheduleResult.error) throw new Error('Failed to load provider schedule');
  if (vacationResult.error) throw new Error('Failed to load provider vacations');
  const scheduleRows = scheduleResult.data;
  const vacationRows = vacationResult.data;

  const days = (scheduleRows ?? []).map((row) => ({
    weekday: row.weekday,
    enabled: row.enabled,
    start: row.start_time,
    end: row.end_time,
    breaks: Array.isArray(row.breaks) ? row.breaks : [],
    // Multi-shift (F6): shift #1 + every extra `shifts` window.
    periods: schedulePeriods(row),
  }));

  const appointmentDurationMinutes = scheduleRows?.[0]?.appointment_duration_minutes ?? 30;
  const maxAppointmentsPerDay = scheduleRows?.[0]?.max_appointments_per_day ?? null;

  return {
    providerId,
    clinicId,
    days,
    vacationDates: (vacationRows ?? []).map((row) => row.vacation_date),
    appointmentDurationMinutes,
    maxAppointmentsPerDay,
  };
}

/**
 * Loads existing appointments for a provider on a given date.
 */
export async function loadExistingAppointments(clinicId: string, providerId: string, date: string): Promise<ScheduledAppointment[]> {
  const previousDate = new Date(`${date}T00:00:00.000Z`);
  previousDate.setUTCDate(previousDate.getUTCDate() - 1);
  const { data, error } = await supabaseAdmin
    .from('appointments')
    .select('id, provider_id, scheduled_at, duration_minutes, status, service')
    .eq('clinic_id', clinicId)
    .eq('provider_id', providerId)
    .gte('appointment_date', previousDate.toISOString().slice(0, 10))
    .lte('appointment_date', date)
    .is('deleted_at', null);

  if (error) {
    throw new Error('Failed to load existing appointments');
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    providerId: row.provider_id,
    startsAt: row.scheduled_at,
    durationMinutes: row.duration_minutes,
    status: row.status,
    serviceName: row.service ?? null,
  }));
}

/**
 * Checks if a clinic is closed on a given date (holiday).
 */
export async function isClinicHoliday(clinicId: string, date: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('clinic_holidays')
    .select('id')
    .eq('clinic_id', clinicId)
    .eq('holiday_date', date);

  if (error) {
    throw new Error('Failed to load clinic holidays');
  }

  return (data ?? []).length > 0;
}

/** Why a calendar day has no bookable slots (Smart-UX — additive, never changes slot generation). */
export type DayStatusReason = 'holiday' | 'weekday_closed' | 'open';

export type DayStatus = {
  date: string;
  /** JS weekday of the date in UTC (0 = Sunday … 6 = Saturday). */
  weekday: number;
  closed: boolean;
  reason: DayStatusReason;
};

/** Injectable readers so the closed-day logic is testable without a DB. */
export type DayStatusDeps = {
  isHoliday?: (clinicId: string, date: string) => Promise<boolean>;
  loadSchedule?: (clinicId: string, providerId: string) => Promise<ProviderSchedule | null>;
};

/**
 * Explains WHY a date has no slots so the public page (and the AI) can say
 * "الخميس مغلق" instead of an ambiguous "لا يوجد أوقات متاحة".
 *
 * Rules, in order:
 *  1. clinic holiday → `holiday` (the schedule is never read),
 *  2. no enabled schedule row for that weekday → `weekday_closed`,
 *  3. otherwise → `open`.
 *
 * Fail-safe: any read failure degrades to `open`, so the UI falls back to its
 * generic empty-slots state instead of falsely telling a patient the clinic is
 * closed. Additive only — `getAvailableSlots` / booking are untouched.
 */
export async function getDayStatus(
  clinicId: string,
  providerId: string,
  date: string,
  deps: DayStatusDeps = {},
): Promise<DayStatus> {
  const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  const readHoliday = deps.isHoliday ?? isClinicHoliday;
  const readSchedule = deps.loadSchedule ?? loadProviderSchedule;

  try {
    if (await readHoliday(clinicId, date)) {
      return { date, weekday, closed: true, reason: 'holiday' };
    }
  } catch {
    // Fail-open: an unreadable holiday calendar must never close a working day.
  }

  try {
    const schedule = await readSchedule(clinicId, providerId);
    const day = schedule?.days?.find((d) => d.weekday === weekday);
    if (!day || day.enabled !== true) {
      return { date, weekday, closed: true, reason: 'weekday_closed' };
    }
    return { date, weekday, closed: false, reason: 'open' };
  } catch {
    return { date, weekday, closed: false, reason: 'open' };
  }
}

/**
 * Returns the active services for a clinic (public-safe, no internal fields).
 * Flexible pricing: `price` is the fixed/default price; null or 0 means
 * "unspecified" (never presented to patients as free). Range/estimate/
 * case-by-case pricing is exposed via pricing_type + price_min/price_max.
 */
export type PublicService = {
  id: string;
  name: string;
  description: string | null;
  duration_minutes: number;
  price: number | null;
  pricing_type: 'unspecified' | 'fixed' | 'estimate' | 'range' | 'case_by_case';
  price_min: number | null;
  price_max: number | null;
  price_visible_to_patients: boolean;
};

export async function getActiveServices(clinicId: string): Promise<PublicService[]> {
  const { data, error } = await supabaseAdmin
    .from('clinic_services')
    .select('id, name, description, duration_minutes, price, pricing_type, price_min, price_max, price_visible_to_patients')
    .eq('clinic_id', clinicId)
    .eq('active', true)
    .is('deleted_at', null)
    .order('name', { ascending: true });

  if (error) {
    throw new Error('Failed to load clinic services');
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    duration_minutes: row.duration_minutes,
    // price = 0 is treated as unspecified, NOT as "free".
    price: row.price != null && Number(row.price) > 0 ? Number(row.price) : null,
    pricing_type: (row.pricing_type ?? 'unspecified') as PublicService['pricing_type'],
    price_min: row.price_min != null ? Number(row.price_min) : null,
    price_max: row.price_max != null ? Number(row.price_max) : null,
    price_visible_to_patients: row.price_visible_to_patients !== false,
  }));
}

/**
 * Returns a single active service by id within a clinic, or null.
 */
export async function getActiveServiceById(clinicId: string, serviceId: string): Promise<{ id: string; name: string; duration_minutes: number } | null> {
  const { data, error } = await supabaseAdmin
    .from('clinic_services')
    .select('id, name, duration_minutes')
    .eq('id', serviceId)
    .eq('clinic_id', clinicId)
    .eq('active', true)
    .is('deleted_at', null)
    .single();

  if (error) {
    return null;
  }

  return data;
}

/**
 * Checks whether a provider is assigned to a service within a clinic.
 * Returns true if the provider_services table has a matching row.
 * Returns null if the table doesn't exist (fallback mode).
 */
async function isProviderAssignedToService(clinicId: string, providerId: string, serviceId: string): Promise<boolean | null> {
  const { data, error } = await supabaseAdmin
    .from('provider_services')
    .select('id')
    .eq('clinic_id', clinicId)
    .eq('provider_id', providerId)
    .eq('service_id', serviceId)
    .maybeSingle();

  if (error) {
    // Table doesn't exist or query failed — fall back to allowing (no assignments configured)
    return null;
  }

  return data !== null;
}

/**
 * Returns active providers for a clinic that have scheduling information.
 * If serviceId is provided, filters to providers that can perform the service
 * (via provider_services link table when present; otherwise returns all active providers).
 */
export async function getActiveProviders(clinicId: string, serviceId?: string): Promise<Array<{ id: string; name: string; title: string | null }>> {
  // Load all active providers for the clinic
  let query = supabaseAdmin
    .from('providers')
    .select('id, name, title')
    .eq('clinic_id', clinicId)
    .is('deleted_at', null);

  const { data: providers, error: providerError } = await query;
  if (providerError) {
    throw new Error('Failed to load providers');
  }

  if (!providers || providers.length === 0) {
    return [];
  }

  // Load provider schedules to filter to those with scheduling info
  const providerIds = providers.map((p) => p.id);
  const { data: schedules, error: scheduleError } = await supabaseAdmin
    .from('provider_schedules')
    .select('provider_id')
    .eq('clinic_id', clinicId)
    .in('provider_id', providerIds);

  if (scheduleError) {
    throw new Error('Failed to load provider schedules');
  }

  const providersWithSchedule = new Set((schedules ?? []).map((s) => s.provider_id));

  // If serviceId is provided, check provider_services link (if table exists)
  let providersForService: Set<string> | null = null;
  if (serviceId) {
    const { data: links, error: linkError } = await supabaseAdmin
      .from('provider_services')
      .select('provider_id')
      .eq('clinic_id', clinicId)
      .eq('service_id', serviceId);

    if (!linkError) {
      providersForService = new Set((links ?? []).map((l) => l.provider_id));
    }
    // If the table doesn't exist (error), we fall back to all providers with schedules
  }

  return providers
    .filter((p) => providersWithSchedule.has(p.id))
    .filter((p) => providersForService === null || providersForService.has(p.id))
    .map((p) => ({ id: p.id, name: p.name, title: p.title ?? null }));
}

/**
 * Returns available slots for a provider on a given date.
 * If serviceId is provided, uses the service duration for slot calculation.
 */
export async function getAvailableSlots(clinicId: string, providerId: string, date: string, limit = 20, serviceId?: string): Promise<string[]> {
  const [schedule, service, assigned] = await Promise.all([
    loadProviderSchedule(clinicId, providerId),
    serviceId ? getActiveServiceById(clinicId, serviceId) : Promise.resolve(null),
    serviceId ? isProviderAssignedToService(clinicId, providerId, serviceId) : Promise.resolve(null),
  ]);
  if (!schedule) {
    throw new Error('Provider not found for this clinic');
  }

  // If serviceId provided, use service duration for slot calculation
  let serviceDurationMinutes = schedule.appointmentDurationMinutes;
  if (serviceId) {
    if (!service) {
      throw new Error('Service not found for this clinic');
    }
    serviceDurationMinutes = service.duration_minutes;

    // Verify the provider is actually assigned to this service
    // (when assignments exist). This prevents querying availability for a provider that doesn't offer the service.
    if (assigned === false) {
      throw new Error('Provider is not assigned to this service');
    }
  }

  const [holiday, existingAppointments] = await Promise.all([
    isClinicHoliday(clinicId, date),
    loadExistingAppointments(clinicId, providerId, date),
  ]);

  return suggestFreeSlots({
    date,
    schedule,
    serviceDurationMinutes,
    existingAppointments,
    holiday,
    limit,
    intervalMinutes: isImagingService(service?.name) ? 15 : serviceDurationMinutes,
    allowImagingOverlap: isImagingServiceWithinHourlyCapacity(service?.name, serviceDurationMinutes),
    serviceName: service?.name ?? null,
  });
}

/**
 * Computes availability for several clinic-local dates from one shared set of
 * provider/service data and one range read for appointments/holidays. Chat's
 * earliest-slot search often checks many dates; the single-date helper above
 * made five serial database reads for every date in that search.
 */
export async function getAvailableSlotsForDates(
  clinicId: string,
  providerId: string,
  dates: string[],
  limit = 20,
  serviceId?: string,
): Promise<Map<string, string[]>> {
  const orderedDates = Array.from(new Set(dates)).sort();
  if (orderedDates.length === 0) return new Map();

  const firstDate = orderedDates[0];
  const previousDate = new Date(`${firstDate}T00:00:00.000Z`);
  previousDate.setUTCDate(previousDate.getUTCDate() - 1);
  const firstAppointmentDate = previousDate.toISOString().slice(0, 10);
  const lastDate = orderedDates[orderedDates.length - 1];

  const [schedule, service, assignedResult, holidayResult, appointmentResult] = await Promise.all([
    loadProviderSchedule(clinicId, providerId),
    serviceId ? getActiveServiceById(clinicId, serviceId) : Promise.resolve(null),
    serviceId ? isProviderAssignedToService(clinicId, providerId, serviceId) : Promise.resolve(null),
    supabaseAdmin
      .from('clinic_holidays')
      .select('holiday_date')
      .eq('clinic_id', clinicId)
      .in('holiday_date', orderedDates),
    supabaseAdmin
      .from('appointments')
      .select('id, provider_id, scheduled_at, duration_minutes, status, appointment_date, service')
      .eq('clinic_id', clinicId)
      .eq('provider_id', providerId)
      .gte('appointment_date', firstAppointmentDate)
      .lte('appointment_date', lastDate)
      .is('deleted_at', null),
  ]);

  if (!schedule) throw new Error('Provider not found for this clinic');
  if (serviceId && !service) throw new Error('Service not found for this clinic');
  if (assignedResult === false) throw new Error('Provider is not assigned to this service');
  if (holidayResult.error) throw new Error('Failed to load clinic holidays');
  if (appointmentResult.error) throw new Error('Failed to load existing appointments');

  const serviceDurationMinutes = service?.duration_minutes ?? schedule.appointmentDurationMinutes;
  const holidayDates = new Set((holidayResult.data ?? []).map((row) => row.holiday_date));
  const appointments = (appointmentResult.data ?? []).map((row) => ({
    appointmentDate: row.appointment_date,
    appointment: {
      id: row.id,
      providerId: row.provider_id,
      startsAt: row.scheduled_at,
      durationMinutes: row.duration_minutes,
      status: row.status,
      serviceName: row.service ?? null,
    } satisfies ScheduledAppointment,
  }));
  const result = new Map<string, string[]>();

  for (const date of orderedDates) {
    const dayBefore = new Date(`${date}T00:00:00.000Z`);
    dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
    const previousDay = dayBefore.toISOString().slice(0, 10);
    const existingAppointments = appointments
      .filter(({ appointmentDate }) => appointmentDate >= previousDay && appointmentDate <= date)
      .map(({ appointment }) => appointment);
    result.set(date, suggestFreeSlots({
      date,
      schedule,
      serviceDurationMinutes,
      existingAppointments,
      holiday: holidayDates.has(date),
      limit,
      intervalMinutes: isImagingService(service?.name) ? 15 : serviceDurationMinutes,
      allowImagingOverlap: isImagingServiceWithinHourlyCapacity(service?.name, serviceDurationMinutes),
      serviceName: service?.name ?? null,
    }));
  }

  return result;
}

/**
 * Finds or creates a patient by phone (then email) within a clinic.
 * Returns the patient id. Never returns the full patient record to callers.
 */
export async function findOrCreatePatient(params: {
  clinicId: string;
  name: string;
  phone?: string | null;
  email?: string | null;
}): Promise<string> {
  const { clinicId, name, email } = params;
  const phone = params.phone ? normalizePhone(params.phone) : null;
  const phoneVariants = phone ? phoneLookupVariants(phone) : [];

  const persistEmailForExistingPatient = async (patientId: string): Promise<string> => {
    const normalizedEmail = email?.trim();
    if (!normalizedEmail) return patientId;

    try {
      const { error } = await supabaseAdmin
        .from('patients')
        .update({ email: normalizedEmail })
        .eq('id', patientId)
        .eq('clinic_id', clinicId);
      if (error) {
        logEvent('booking_patient_email_update_failed', {
          clinic_id: clinicId,
          patient_id: patientId,
          error: error.message,
        }, 'warn');
      }
    } catch (error) {
      // The booking should still proceed if an existing patient's optional
      // email cannot be refreshed. The email receipt remains best-effort too.
      logEvent('booking_patient_email_update_failed', {
        clinic_id: clinicId,
        patient_id: patientId,
        error: error instanceof Error ? error.message : 'Unknown error',
      }, 'warn');
    }
    return patientId;
  };

  const findExistingPatient = async (): Promise<string | null> => {
    if (phone) {
      const { data } = await supabaseAdmin
        .from('patients')
        .select('id')
        .eq('clinic_id', clinicId)
        .in('phone_number', phoneVariants)
        .is('deleted_at', null)
        .limit(1)
        .maybeSingle();
      if (data) return persistEmailForExistingPatient(data.id);
    }
    if (email) {
      const { data } = await supabaseAdmin
        .from('patients')
        .select('id')
        .eq('clinic_id', clinicId)
        .ilike('email', email)
        .is('deleted_at', null)
        .limit(1)
        .maybeSingle();
      if (data) return persistEmailForExistingPatient(data.id);
    }
    return null;
  };

  // 1. Lookup by phone
  if (phone) {
    const { data: byPhone, error: phoneError } = await supabaseAdmin
      .from('patients')
      .select('id')
      .eq('clinic_id', clinicId)
      .in('phone_number', phoneVariants)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle();

    if (!phoneError && byPhone) {
      return persistEmailForExistingPatient(byPhone.id);
    }
  }

  // 2. Lookup by email
  if (email) {
    const { data: byEmail, error: emailError } = await supabaseAdmin
      .from('patients')
      .select('id')
      .eq('clinic_id', clinicId)
      .ilike('email', email)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle();

    if (!emailError && byEmail) {
      return persistEmailForExistingPatient(byEmail.id);
    }
  }

  // 3. Create new patient
  const { data: created, error: createError } = await supabaseAdmin
    .from('patients')
    .insert({
      clinic_id: clinicId,
      full_name: name,
      // NULL (not '') — the unique index (clinic_id, lower(email)) treats ''
      // as a value, so two phone-only patients in the same clinic would collide.
      email: email ?? null,
      phone_number: phone ?? null,
    })
    .select('id')
    .single();

  if (createError) {
    // Concurrent booking requests for the same patient can both miss the
    // initial lookup. The database uniqueness constraint wins; re-read the
    // tenant-scoped patient rather than turning the second booking into 500.
    if (createError.code === '23505' || /duplicate key/i.test(createError.message)) {
      const existing = await findExistingPatient();
      if (existing) return existing;
    }
    throw new Error('Failed to create patient record');
  }

  return created.id;
}

/**
 * Generates a cryptographically secure, non-guessable booking token.
 * Returns the raw token (returned to the patient) and its SHA-256 hash (stored).
 */
function generateBookingToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  return { token, tokenHash };
}

/**
 * Validates a patient phone number before an appointment is created.
 *
 * This is a hard server-side rule — the phone is required to place a booking
 * (for contact/reminders and appointment reschedules/cancellations). It must be
 * a non-empty, non-whitespace string of a plausible phone form (digits with
 * optional leading "+", spaces, dashes, parentheses). Rejects null, blank,
 * and values that look nothing like a phone number.
 */
/**
 * Phone validity for the booking flow (fix [5] — phone is OPTIONAL).
 * ABSENT (null / undefined / empty / whitespace) is VALID: a booking must never
 * be blocked for a missing phone. A PROVIDED value must still be a plausible
 * phone (5–30 chars, digits with optional leading + and common separators) so
 * garbage like "call me" is rejected and never stored.
 * NOTE: `lib/booking/bookingPhone.ts` is the strict legacy-form mirror — the
 * public booking form still requires a phone; only the AI conversation path
 * treats absence as acceptable.
 */
export function isValidBookingPhone(value: unknown): value is string {
  if (value === null || value === undefined) return true;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0) return true;
  if (trimmed.length < 5 || trimmed.length > 30) return false;
  // Digits with optional leading + and common separators; no letters/symbols.
  return /^\+?[0-9()[\]\s-]{4,29}$/.test(trimmed) && /\d/.test(trimmed);
}

/**
 * Verifies a slot is still available at booking time and creates a tentative appointment.
 * Re-checks availability to prevent double-booking between GET and POST.
 * Generates a secure booking token so the patient can later confirm/cancel without staff auth.
 */
export async function createBooking(params: {
  clinicId: string;
  providerId: string;
  service: string;
  date: string;
  time: string;
  patientId: string;
  serviceId?: string;
  conversationId?: string | null;
  durationMinutes?: number;
  initialStatus?: 'tentative' | 'pending_confirmation' | 'confirmed';
  /**
   * Clinic IANA zone (e.g. "Asia/Hebron"). When supplied, `date`+`time` are
   * treated as CLINIC-LOCAL wall clock and converted to the matching UTC
   * instant — fixing the wall-clock-as-UTC bug where a spoken "9:00" was
   * stored as 09:00Z (= 12:00 in Palestine). Omitted → legacy UTC composition
   * (the public booking route keeps its current contract until it migrates
   * deliberately).
   */
  timeZone?: string;
}): Promise<{ id: string; scheduled_at: string; status: string; booking_token: string }> {
  const {
    clinicId,
    providerId,
    service,
    date,
    time,
    patientId,
    serviceId,
    conversationId,
    durationMinutes,
    initialStatus = 'tentative',
    timeZone,
  } = params;

  // A chat-originated booking may carry its source conversation. Verify its
  // clinic ownership before persisting the link; the public booking page can
  // still create a booking without a conversation.
  if (conversationId) {
    const { data: conversation, error: conversationError } = await supabaseAdmin
      .from('conversations')
      .select('id')
      .eq('id', conversationId)
      .eq('clinic_id', clinicId)
      .is('deleted_at', null)
      .maybeSingle();
    if (conversationError || !conversation) {
      throw new Error('Conversation not found for this clinic');
    }
  }

  const schedule = await loadProviderSchedule(clinicId, providerId);
  if (!schedule) {
    throw new Error('Provider not found for this clinic');
  }

  // Resolve duration: explicit durationMinutes > service catalog duration > provider schedule default
  let resolvedDuration = durationMinutes ?? schedule.appointmentDurationMinutes;
  if (serviceId) {
    const service = await getActiveServiceById(clinicId, serviceId);
    if (!service) {
      throw new Error('Service not found for this clinic');
    }
    resolvedDuration = service.duration_minutes;

    // Verify the provider is actually assigned to this service
    // (when assignments exist). This prevents booking a provider for a service they don't offer.
    const assigned = await isProviderAssignedToService(clinicId, providerId, serviceId);
    if (assigned === false) {
      throw new Error('Provider is not assigned to this service');
    }
  }

  // F2 fix (wall-clock-as-UTC): with the clinic zone, the spoken local time is
  // stored as the TRUE instant (09:00 Asia/Hebron ⇒ 06:00Z), and the
  // availability re-check decodes that instant in CLINIC-local time.
  const startsAt = timeZone
    ? clinicLocalToInstant(date, time, timeZone).toISOString()
    : `${date}T${time}:00.000Z`;
  await withBookingTiming('slot_search_and_recheck', clinicId, conversationId ?? null, async () => {
    const holiday = await isClinicHoliday(clinicId, date);
    const existingAppointments = await loadExistingAppointments(clinicId, providerId, date);

    // Re-check availability at booking time (with an explicit audit trail).
    logEvent('booking_insert_attempt', {
      clinic_id: clinicId,
      provider_id: providerId,
      patient_id: patientId,
      date,
      time,
      starts_at: startsAt,
      duration_minutes: resolvedDuration,
    });
    const availability = checkSlotAvailability({
      startsAt,
      durationMinutes: resolvedDuration,
      serviceDurationMinutes: resolvedDuration,
      schedule,
      existingAppointments,
      holiday,
      timeZone,
      allowImagingOverlap: isImagingServiceWithinHourlyCapacity(service, resolvedDuration),
      serviceName: service,
    });

    if (!availability.available) {
      throw new Error(`Slot unavailable: ${availability.reason}`);
    }
  });

  const { token, tokenHash } = generateBookingToken();

  const { data, error } = await withBookingTiming('appointment_insert', clinicId, conversationId ?? null, () =>
    supabaseAdmin
      .from('appointments')
      .insert({
        clinic_id: clinicId,
        provider_id: providerId,
        patient_id: patientId,
        service,
        service_id: serviceId ?? null,
        conversation_id: conversationId ?? null,
        appointment_date: date,
        scheduled_at: startsAt,
        duration_minutes: resolvedDuration,
        status: initialStatus,
        booking_token: tokenHash,
      })
      .select('id, scheduled_at, status')
      .single()
  );

  if (error) {
    logEvent('booking_insert_failure', { clinic_id: clinicId, provider_id: providerId, patient_id: patientId, starts_at: startsAt, error: error.message }, 'error');
    // Detect unique constraint violation (race condition — slot was booked concurrently)
    if (error.code === '23505' || /duplicate key/i.test(error.message)) {
      throw new Error('Slot unavailable: concurrent booking');
    }
    throw new Error('Failed to create appointment');
  }
  logEvent('booking_insert_success', { clinic_id: clinicId, appointment_id: data.id, starts_at: startsAt });
  await recordGrowthMilestoneEvent({ clinicId, eventType: 'first_booking_created' });

  // Send the booking receipt as soon as the appointment is durable. Email
  // delivery is best-effort and never rolls back a successful booking.
  try {
    const { data: patient } = await supabaseAdmin
      .from('patients')
      .select('email, full_name')
      .eq('id', patientId)
      .eq('clinic_id', clinicId)
      .maybeSingle();
    const recipient = patient?.email ?? null;
    if (recipient) {
      const { data: clinic } = await supabaseAdmin
        .from('clinics')
        .select('name')
        .eq('id', clinicId)
        .maybeSingle();
      await sendBookingConfirmationEmail({
        clinicId,
        appointmentId: data.id,
        to: recipient,
        clinicName: clinic?.name ?? 'العيادة',
        patientName: patient?.full_name ?? 'المريض/ة',
        service,
        date,
        time,
      });
    }
  } catch (emailError) {
    logEvent('booking_confirmation_email_failure', {
      clinic_id: clinicId,
      appointment_id: data.id,
      error: emailError instanceof Error ? emailError.message : 'Unknown email error',
    }, 'error');
  }

  // Keep a public-safe booking summary in the conversation metadata in
  // addition to the relational `conversation_id` link. This lets the chat
  // resume its booking state without querying appointment details.
  if (conversationId) {
    const { data: conversation, error: metadataLoadError } = await supabaseAdmin
      .from('conversations')
      .select('metadata')
      .eq('id', conversationId)
      .eq('clinic_id', clinicId)
      .maybeSingle();
    if (metadataLoadError || !conversation) {
      logEvent('booking_conversation_link_failed', { clinic_id: clinicId, appointment_id: data.id, conversation_id: conversationId }, 'error');
    } else {
      const metadata = (conversation.metadata ?? {}) as Record<string, unknown>;
      const { error: metadataUpdateError } = await supabaseAdmin
        .from('conversations')
        .update({
          metadata: {
            ...metadata,
            booking: {
              ...(metadata.booking as Record<string, unknown> ?? {}),
              appointment_id: data.id,
              service_id: serviceId ?? null,
              provider_id: providerId,
              status: initialStatus,
              // Persisted so later turns ("موعدي متى؟") answer from REAL
              // data instead of inventing a slot.
              scheduled_at: startsAt,
              updated_at: new Date().toISOString(),
            },
          },
        })
        .eq('id', conversationId)
        .eq('clinic_id', clinicId);
      if (metadataUpdateError) {
        logEvent('booking_conversation_link_failed', { clinic_id: clinicId, appointment_id: data.id, conversation_id: conversationId }, 'error');
      }
    }
  }

  // Schedule appointment reminders (best-effort — communication failure must NOT fail the booking)
  try {
    await createAppointmentReminders({
      clinicId,
      appointmentId: data.id,
      scheduledAt: startsAt,
      channels: ['email', 'sms', 'whatsapp'],
      patientId,
      client: supabaseAdmin,
    });
    logEvent('booking_acknowledgement_scheduled', { clinic_id: clinicId, appointment_id: data.id });
  } catch (commError) {
    logEvent('booking_acknowledgement_failure', {
      clinic_id: clinicId,
      appointment_id: data.id,
      error: commError instanceof Error ? commError.message : String(commError),
    }, 'error');
  }

  return { ...data, booking_token: token };
}

/**
 * Loads a public appointment by clinic + id + token hash.
 * Returns null if the appointment does not exist, is not in the clinic,
/**
 * Loads a public (token-authorized) appointment row.
 * Returns null when the appointment belongs to another clinic, is soft-deleted,
 * or the token does not match. Never returns sensitive patient data.
 *
 * `patient_id` + `appointment_date` are carried ONLY for the clinic-facing
 * in-app notification (B14). The public routes whitelist the fields they return,
 * so no patient data ever leaves through the HTTP response.
 */
export type PublicAppointmentRecord = {
  id: string;
  status: string;
  patient_id: string | null;
  appointment_date: string | null;
  google_event_id?: string | null;
};

/** Token-scoped, clinic-scoped appointment read used by confirm/cancel. */
async function loadPublicAppointment(clinicId: string, appointmentId: string, token: string): Promise<PublicAppointmentRecord | null> {
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const { data, error } = await supabaseAdmin
    .from('appointments')
    .select('id, status, patient_id, appointment_date, google_event_id')
    .eq('clinic_id', clinicId)
    .eq('id', appointmentId)
    .eq('booking_token', tokenHash)
    .is('deleted_at', null)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  return {
    id: data.id,
    status: data.status,
    patient_id: data.patient_id ?? null,
    appointment_date: data.appointment_date ?? null,
    google_event_id: (data as { google_event_id?: string | null }).google_event_id ?? null,
  };
}

/**
 * Confirms a public booking (tentative → confirmed).
 * Requires the secure booking token. Clinic-scoped and appointment-scoped.
 * Returns only public-safe data.
 */
export async function confirmPublicBooking(params: { clinicId: string; appointmentId: string; token: string }): Promise<{ id: string; status: string }> {
  const { clinicId, appointmentId, token } = params;

  const appointment = await loadPublicAppointment(clinicId, appointmentId, token);
  if (!appointment) {
    throw new Error('Appointment not found');
  }

  if (appointment.status === 'confirmed') {
    throw new Error('Appointment already confirmed');
  }

  if (appointment.status !== 'tentative') {
    throw new Error('Appointment cannot be confirmed');
  }

  const { data, error } = await supabaseAdmin
    .from('appointments')
    .update({ status: 'confirmed' })
    .eq('clinic_id', clinicId)
    .eq('id', appointmentId)
    .eq('booking_token', createHash('sha256').update(token).digest('hex'))
    .select('id, status')
    .single();

  if (error) {
    throw new Error('Failed to confirm appointment');
  }

  // Confirmation communications are queued separately per enabled channel so a
  // provider failure is retried only for that channel (not masked by email success).
  try {
    const settings = await getClinicCommunicationSettings(clinicId);
    const channels = filterEnabledChannels(settings, channelsForNotificationType(settings, 'appointment_confirmation'));
    if (channels.length > 0) {
      await supabaseAdmin.from('notification_queue').insert(channels.map((channel) => ({
        clinic_id: clinicId,
        appointment_id: appointmentId,
        patient_id: appointment.patient_id,
        channel,
        type: 'appointment_confirmation',
        payload: { status: 'confirmed' },
        status: 'pending',
        scheduled_for: new Date(Date.now() + 60 * 1000).toISOString(),
      })));
    }
    logEvent('booking_confirmation_communication_scheduled', { clinic_id: clinicId, appointment_id: appointmentId });
  } catch (commError) {
    logEvent('booking_confirmation_communication_failure', {
      clinic_id: clinicId,
      appointment_id: appointmentId,
      error: commError instanceof Error ? commError.message : String(commError),
    }, 'error');
  }

  return { id: data.id, status: data.status };
}

/**
 * Reschedules a patient's own appointment via the public portal.
 * Requires the secure booking token — no staff authentication.
 * Verifies ownership (clinic + token hash), then re-checks availability
 * and atomically updates the appointment. Returns only public-safe data.
 */
export async function reschedulePublicBooking(params: {
  clinicId: string;
  appointmentId: string;
  token: string;
  date: string;
  time: string;
}): Promise<{ id: string; scheduled_at: string; appointment_date: string; status: string; patient_id: string | null }> {
  const { clinicId, appointmentId, token, date, time } = params;

  // 1. Verify ownership: appointment must exist in this clinic with this token hash.
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const { data: appointment, error: loadError } = await supabaseAdmin
    .from('appointments')
    .select('id, status, provider_id')
    .eq('clinic_id', clinicId)
    .eq('id', appointmentId)
    .eq('booking_token', tokenHash)
    .is('deleted_at', null)
    .maybeSingle();

  if (loadError || !appointment) {
    throw new Error('Appointment not found');
  }

  // 2. Status eligibility
  const INELIGIBLE = new Set(['cancelled', 'completed', 'no_show']);
  if (INELIGIBLE.has(appointment.status)) {
    throw new Error(`Appointment cannot be rescheduled from status: ${appointment.status}`);
  }

  if (!appointment.provider_id) {
    throw new Error('Appointment has no provider assigned — reschedule not possible');
  }

  // 3. Use existing atomic, availability-checking reschedule service.
  // It re-validates clinic scoping, provider/service context, availability
  // (against other appointments), and updates atomically (race-safe).
  const { rescheduleAppointment } = await import('./appointmentReschedule');
  const updated = await rescheduleAppointment({ clinicId, appointmentId, date, time });
  return updated;
}

/**
 * Cancels a public booking (tentative/confirmed → cancelled).
 * Requires the secure booking token. Clinic-scoped and appointment-scoped.
 * Returns only public-safe data.
 */
export async function cancelPublicBooking(params: { clinicId: string; appointmentId: string; token: string }): Promise<PublicAppointmentRecord> {
  const { clinicId, appointmentId, token } = params;

  const appointment = await loadPublicAppointment(clinicId, appointmentId, token);
  if (!appointment) {
    throw new Error('Appointment not found');
  }

  if (appointment.status === 'cancelled') {
    throw new Error('Appointment already cancelled');
  }

  if (appointment.status !== 'tentative' && appointment.status !== 'confirmed') {
    throw new Error('Appointment cannot be cancelled');
  }

  const { data, error } = await supabaseAdmin
    .from('appointments')
    .update({ status: 'cancelled' })
    .eq('clinic_id', clinicId)
    .eq('id', appointmentId)
    .eq('booking_token', createHash('sha256').update(token).digest('hex'))
    .select('id, status')
    .single();

  if (error) {
    throw new Error('Failed to cancel appointment');
  }

  // Cancel pending reminders (best-effort — failure must NOT fail the cancellation)
  try {
    await cancelAppointmentReminders({
      clinicId,
      appointmentId,
      client: supabaseAdmin,
    });
    logEvent('booking_cancellation_reminders_cancelled', { clinic_id: clinicId, appointment_id: appointmentId });
  } catch (commError) {
    logEvent('booking_cancellation_reminder_cancel_failure', {
      clinic_id: clinicId,
      appointment_id: appointmentId,
      error: commError instanceof Error ? commError.message : String(commError),
    }, 'error');
  }

  // Delete the linked Google Calendar event (best-effort) so stale events do
  // not linger after a public cancellation.
  if (appointment.google_event_id) {
    try {
      const { deleteGoogleCalendarEvent } = await import('@/lib/services/googleCalendarBooking');
      await deleteGoogleCalendarEvent(clinicId, appointment.google_event_id);
      await supabaseAdmin
        .from('appointments')
        .update({ google_event_id: null, needs_google_sync: false, google_sync_blocked_at: null })
        .eq('clinic_id', clinicId)
        .eq('id', appointmentId);
    } catch (deleteError) {
      logEvent('google_calendar_cancelled_event_delete_failed', {
        clinic_id: clinicId,
        appointment_id: appointmentId,
        google_event_id: appointment.google_event_id,
        reason: deleteError instanceof Error ? deleteError.message : String(deleteError),
      }, 'warn');
    }
  }


  // patient_id/appointment_date come from the authorized load above. They are
  // used by the cancel route only to build the clinic-facing in-app notification
  // (B14); the public HTTP response never forwards them.
  return {
    id: data.id,
    status: data.status,
    patient_id: appointment.patient_id,
    appointment_date: appointment.appointment_date,
  };
}
