import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';
import { DEFAULT_GROQ_MODEL, getProvider, getRegisteredProvider } from './provider';
import { ensureActivityProviderConfigured, ensureAIProviders, getActivityProviderRoute } from './providers/registry';
import { retrieveContext, clearRetrievalCache } from './contextRetrieval';
import { buildFastClinicPrompt, buildPrompt } from './promptManager';
import { analyzeAndPersistMessage } from '@/lib/services/conversationIntelligence';
import { getConversationHistory } from '@/lib/services/messageService';
import { updateConversationState } from '@/lib/services/conversationService';
import { notifyStaffForHandoff } from '@/lib/services/notificationService';
import { calculateCost } from '@/lib/services/aiCostService';
import { moderateUserPrompt, ContentFlaggedError } from './security';
import { detectLanguage } from '@/lib/services/knowledge/multilingual';
import { estimateTokenCount } from '@/lib/services/knowledge/contextAssembly';
import arMessages from '@/messages/ar.json';
import enMessages from '@/messages/en.json';
import { extractClinicNameFromWelcomeTicker } from '@/lib/services/askClinicPresentation';
import type { Message } from '@/types/db';
import type { AssembledContext, SourceCitation } from '@/lib/services/knowledge/contextAssembly';
import type { RetrievalResult } from '@/lib/services/knowledge/retrieval';
import {
  loadClinicOperatingData,
  loadClinicWorkingHours,
  loadReceptionistConversationState,
  loadClinicProfile,
  persistReceptionistSlot,
  OPERATIVE_CONVERSATION_INTENTS,
  type ClinicOperatingData,
  type ReceptionistConversationState,
  type ClinicProfile,
} from '@/lib/ai/clinicDataContext';
import { containsConfirmationWord, matchServiceByName } from '@/lib/ai/conversationBooking';
import { classifyIntentFastPath, extractRequestedServiceFromText } from '@/lib/ai/intentClassifier';
import { detectConversationIntelligence, extractPatientNameFromBookingReply } from '@/lib/ai/intelligence';
import { findEarliestAvailableSlot, findClinicLevelSlots, resolveFirstProviderForService, resolveServiceByName, resolveProviderByName } from '@/lib/ai/availabilityTool';
import { ARABIC_WEEKDAYS, clinicLocalToInstant, zonedParts } from '@/lib/services/clinicClock';
import { format12h } from '@/lib/time/format';
import {
  understandMessage,
  applyUnderstandingToState,
  availabilityPreferencesChanged,
  isAvailabilityTimesInquiry,
} from '@/lib/ai/understanding';
import { saveConversationContext, type ConversationContext } from '@/lib/ai/conversationContext';
import { buildDiscoveryGuidance } from '@/lib/ai/discoveryGuidance';
import { unavailableReply, expressesTreatmentDesire } from '@/lib/ai/replyText';
import { persistHandoffReply } from '@/lib/ai/handoffMessages';
import { generateWithFailover, openStreamWithFailover } from '@/lib/ai/resilience';
import { getChatBookingPolicy } from '@/lib/ai/chatBookingPolicy';
import { persistPendingBookingLead } from '@/lib/services/pendingBookingLead';
import { IncompleteAIStreamError } from './providers/openaiCompatibleStream';

type HistoryMessage = Pick<Message, 'role' | 'content'>;

/**
 * Registers the active AI provider based on the AI_PROVIDER environment variable.
 * - AI_PROVIDER=ollama → Ollama (local, zero-cost)
 * - AI_PROVIDER=openai or unset → OpenAI (cloud, production)
 * Both providers are registered so getProvider() falls back correctly.
 */
ensureAIProviders();

/**
 * Confidence threshold below which the AI should refuse to answer
 * and fall back to a safe response.
 */
const HALLUCINATION_CONFIDENCE_THRESHOLD = 0.7;

/**
 * Maximum context tokens to pass to the AI model.
 */
const MAX_CONTEXT_TOKENS = 2000;

/**
 * Maximum conversation history tokens to include in the prompt.
 */
const MAX_HISTORY_TOKENS = 1000;

async function withTiming<T>(stage: string, clinicId: string, run: () => PromiseLike<T> | T): Promise<T> {
  const startedAt = Date.now();
  let outcome: 'ok' | 'error' = 'ok';
  try {
    return await run();
  } catch (error) {
    outcome = 'error';
    throw error;
  } finally {
    logEvent('[TIMING]', {
      stage,
      clinic_id: clinicId,
      elapsed_ms: Date.now() - startedAt,
      outcome,
    });
  }
}

function persistReceptionistSlotTimed(
  clinicId: string,
  conversationId: string,
  fields: Parameters<typeof persistReceptionistSlot>[2],
): Promise<void> {
  return withTiming('persistReceptionistSlot', clinicId, () =>
    persistReceptionistSlot(clinicId, conversationId, fields)
  );
}

function saveConversationContextTimed(
  clinicId: string,
  conversationId: string,
  context: ConversationContext,
): Promise<boolean> {
  return withTiming('saveConversationContext', clinicId, () =>
    saveConversationContext(clinicId, conversationId, context)
  );
}

function resolveBookingServiceHint(
  hint: string | null | undefined,
  services: ClinicOperatingData['services'],
) {
  if (!hint?.trim()) return undefined;
  const directMatch = matchServiceByName(hint, services);
  if (directMatch) return directMatch;

  // Imaging patients use “تصوير طبقية” for a CBCT scan while the catalog may
  // use “تصوير طبقي CBCT”. Only resolve this alias when the clinic has one
  // matching modality, so ambiguous catalogs still require clarification.
  const imagingModality = /(?:\bcbct\b|سي\s*بي\s*سي\s*تي|طبقي(?:ة)?|مقطعي(?:ة)?|(?:أشعة|اشعة)\s+مقطعية)/i;
  if (!imagingModality.test(hint)) return undefined;
  const modalityMatches = services.filter((service) => imagingModality.test(service.name));
  return modalityMatches.length === 1 ? modalityMatches[0] : undefined;
}

function normalizeBookingPatientName(value: string | null | undefined): string | null {
  const name = value
    ?.replace(/\s+(?:تلفون|الهاتف|هاتف|رقم(?:\s*(?:الهاتف|تلفون|هاتف))?|جوال|واتساب|phone|mobile)[\s\S]*$/i, '')
    .replace(/[،,;]+$/g, '')
    .trim();
  if (!name || /[\d٠-٩]/.test(name) || /(?:تلفون|الهاتف|هاتف|جوال|رقم)/.test(name)) return null;
  return name;
}

function assistantAskedForBookingConsent(text: string): boolean {
  return /(?:نعم|موافق|تؤكد|تأكدي|توافق|confirm|agree|yes)/i.test(text) &&
    /(?:حجز|موعد|booking|appointment)/i.test(text);
}

function assistantAskedForPatientName(text: string): boolean {
  return /(?:الاسم\s+الكامل|ما\s+(?:هو\s+)?(?:الاسم|اسم)|شو\s+اسم|اسمك|اسم\s+المريض|full\s+name|what(?:'s|\s+is)\s+your\s+name)/i.test(text);
}

function isBookingStatusInquiry(text: string): boolean {
  const mentionsBooking = /(?:حجز|موعد|booking|appointment)/i.test(text);
  const mentionsStatus = /(?:\b(?:booked|confirmed|scheduled)\b|تم\s+(?:(?:تأكيد|تثبيت)\s+)?(?:ال)?(?:حجز|موعد)|(?:ال)?(?:حجز|موعد)\s+(?:تم|تأكد|تأكدت|تثبت|مؤكد|محجوز)|(?:انحجز(?:ت)?|محجوز|مؤكد))/i.test(text);
  const isQuestion = /[؟?]/.test(text) || /^(?:هل|is|was|did|has|have)\b/i.test(text.trim());
  return mentionsBooking && mentionsStatus && isQuestion;
}

function bookingStatusReply(
  status: 'confirmed' | 'pending_confirmation' | 'not_confirmed' | 'cancelled' | 'unknown',
  language: 'ar' | 'en'
): string {
  if (language === 'en') {
    if (status === 'confirmed') return 'Yes, your appointment has been recorded and confirmed by the clinic.';
    if (status === 'pending_confirmation') return 'Your appointment request is recorded, but it is still awaiting the clinic’s confirmation.';
    if (status === 'not_confirmed') return 'No, the appointment has not been confirmed yet. A suggested time is not a confirmed booking; complete the confirmation step in the booking card if shown.';
    if (status === 'cancelled') return 'The appointment is recorded as cancelled.';
    return 'I cannot verify the appointment status from this conversation right now. Please contact the clinic reception to confirm it.';
  }
  if (status === 'confirmed') return 'نعم، تم تسجيل موعدك وتأكيده لدى العيادة.';
  if (status === 'pending_confirmation') return 'تم تسجيل طلب الموعد، لكنه ما زال بانتظار تأكيد العيادة.';
  if (status === 'not_confirmed') return 'لا، لم يتم تأكيد الموعد نهائياً بعد. الوقت المقترح لا يعني أن الحجز تم؛ أكمل خطوة التأكيد في بطاقة الحجز إن ظهرت.';
  if (status === 'cancelled') return 'حالة الموعد مسجلة على أنها ملغاة.';
  return 'لا أستطيع التحقق من حالة الموعد من بيانات المحادثة حالياً. يرجى التواصل مع فريق الاستقبال لتأكيده.';
}

const FAST_STRUCTURED_RAG_INTENTS = new Set([
  'greeting',
  'goodbye',
  'pricing_inquiry',
  'clinic_hours',
  'appointment_booking',
]);
const FAST_INFORMATIONAL_RAG_INTENTS = new Set(['services_inquiry', 'location', 'appointment_booking']);

function shouldSkipClinicRag(intent: string, semanticFastPath?: boolean): boolean {
  return FAST_STRUCTURED_RAG_INTENTS.has(intent) ||
    (semanticFastPath === true && (FAST_INFORMATIONAL_RAG_INTENTS.has(intent) || intent === 'unknown'));
}

async function generateChatReply(
  prompt: string,
  activityType: string | null | undefined,
  onToken?: (chunk: string) => void,
  clinicId?: string,
) {
  const route = ensureActivityProviderConfigured(activityType);
  const { primaryProviderId: preferredProviderId, allowedProviderIds } = route;
  if (!onToken) {
    return generateWithFailover({ prompt, preferredProviderId, allowedProviderIds, activityType, maxTokens: 500 });
  }

  const startedAt = Date.now();
  let firstChunkLogged = false;
  const logFirstChunk = (provider: string | undefined, source: 'stream' | 'buffered_fallback') => {
    if (firstChunkLogged) return;
    firstChunkLogged = true;
    logEvent('ai_first_chunk', {
      clinic_id: clinicId,
      provider: provider ?? preferredProviderId,
      activity: activityType ?? null,
      source,
      elapsed_ms: Date.now() - startedAt,
    });
  };

  let streamedText = '';
  try {
    const { stream, providerId } = await openStreamWithFailover({
      prompt,
      preferredProviderId,
      allowedProviderIds,
      activityType,
      maxTokens: 500,
    });
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      if (!chunk) continue;
      streamedText += chunk;
      logFirstChunk(providerId, 'stream');
      onToken(chunk);
    }
    const finalChunk = decoder.decode();
    if (finalChunk) {
      streamedText += finalChunk;
      logFirstChunk(providerId, 'stream');
      onToken(finalChunk);
    }
    if (streamedText) {
      if (Array.from(streamedText.trim()).length < 2) {
        throw new IncompleteAIStreamError('AI provider returned an unusually short response');
      }
      const model = providerId === 'groq' || providerId.startsWith('groq-')
        ? process.env.GROQ_MODEL ?? DEFAULT_GROQ_MODEL
        : providerId === 'openai'
          ? process.env.OPENAI_MODEL ?? 'gpt-4o-mini'
          : undefined;
      return {
        text: streamedText,
        providerId,
        model,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        raw: { streaming: true },
      };
    }
  } catch (err) {
    if (streamedText) {
      if (err instanceof IncompleteAIStreamError) throw err;
      throw new IncompleteAIStreamError();
    }
    logEvent('ai_stream_fallback_to_generate', {
      preferred_provider: preferredProviderId ?? process.env.AI_PROVIDER ?? 'openai',
      error: err instanceof Error ? err.message : String(err),
    }, 'warn');
  }

  // Providers without a streaming endpoint, or an empty stream, retain the
  // existing resilient generation path and reveal its completed text at once.
  const result = await generateWithFailover({
    prompt,
    preferredProviderId,
    allowedProviderIds,
    activityType,
    maxTokens: 500,
  }).catch(() => {
    throw new IncompleteAIStreamError();
  });
  if (Array.from(result.text.trim()).length < 2) {
    throw new IncompleteAIStreamError('AI provider returned an unusually short response');
  }
  if (result.text) {
    logFirstChunk(result.providerId, 'buffered_fallback');
    onToken(result.text);
  }
  return result;
}

/**
 * Maps the clinic profile to prompt facts. Hala's stored clinic name is a slug,
 * so use the same localized display name as its public page in that case.
 */
function buildClinicInfo(profile?: ClinicProfile | null, text = ''): {
  name?: string;
  address?: string;
  phone?: string;
  website?: string;
} {
  if (!profile || !profile.hasProfile) return {};
  const info: { name?: string; address?: string; phone?: string; website?: string } = {};
  const locale = detectLanguage(text) === 'en' ? 'en' : 'ar';
  const storedNameIsSlug =
    profile.slug?.toLowerCase() === 'hala-clinic' &&
    profile.name?.trim().toLowerCase() === profile.slug.toLowerCase();
  const welcomeTicker = locale === 'en'
    ? enMessages.publicPage.welcomeTicker
    : arMessages.publicPage.welcomeTicker;
  const localizedHalaName = storedNameIsSlug
    ? extractClinicNameFromWelcomeTicker(welcomeTicker, locale) ?? (locale === 'en' ? 'Hala Clinic' : 'عيادة حلا')
    : null;
  if (localizedHalaName || profile.name) info.name = localizedHalaName ?? profile.name;
  if (profile.address) info.address = profile.address;
  if (profile.phone) info.phone = profile.phone;
  if (profile.website) info.website = profile.website;
  return info;
}

function replaceClinicSlugInHistory(
  history: HistoryMessage[],
  slug: string | null | undefined,
  displayName: string | undefined
): HistoryMessage[] {
  if (!slug || !displayName || slug.toLowerCase() === displayName.toLowerCase()) return history;
  const escapedSlug = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const slugPattern = new RegExp(escapedSlug, 'gi');
  const displayNameDescriptor = /^(عيادة|مركز)\s/.exec(displayName)?.[1];
  const descriptorSlugPattern = displayNameDescriptor
    ? new RegExp(`${displayNameDescriptor}\\s+${escapedSlug}`, 'gi')
    : null;
  return history.map((message) => {
    if (message.role !== 'assistant') return message;
    const content = descriptorSlugPattern
      ? message.content.replace(descriptorSlugPattern, displayName)
      : message.content;
    return { ...message, content: content.replace(slugPattern, displayName) };
  });
}

/**
 * Summarizes conversation history to fit within token limits.
 * If the history is too long, it summarizes older messages.
 *
 * @param history The conversation history messages.
 * @param maxTokens The maximum number of tokens to allow.
 * @returns A trimmed/summarized history array.
 */
function summarizeHistory(history: HistoryMessage[], maxTokens: number): HistoryMessage[] {
  if (!history || history.length === 0) return [];

  let totalTokens = 0;
  const trimmed: HistoryMessage[] = [];

  // Iterate from newest to oldest, keeping messages until we hit the token limit
  for (let i = history.length - 1; i >= 0; i--) {
    const msg = history[i];
    const msgTokens = estimateTokenCount(msg.content);
    if (totalTokens + msgTokens > maxTokens) {
      // If this message alone exceeds the limit, summarize it
      if (msgTokens > maxTokens) {
        trimmed.unshift({
          role: msg.role,
          content: msg.content.slice(0, Math.floor(maxTokens * 4)).trim() + '... [truncated]',
        });
      }
      break;
    }
    totalTokens += msgTokens;
    trimmed.unshift(msg);
  }

  return trimmed;
}

/**
 * Checks if the conversation has already addressed a similar question
 * to avoid asking the user to repeat themselves.
 *
 * @param history The conversation history.
 * @param currentQuestion The current user question.
 * @returns True if a similar question was recently asked.
 */
function hasRecentSimilarQuestion(history: HistoryMessage[], currentQuestion: string): boolean {
  if (!history || history.length === 0) return false;

  const recentQuestions = history
    .filter((msg) => msg.role === 'patient')
    .slice(-3) // Check last 3 patient messages
    .map((msg) => msg.content.toLowerCase().trim());

  const current = currentQuestion.toLowerCase().trim();

  return recentQuestions.some((q) => {
    // Simple similarity: check if questions share significant overlap
    const currentWords = new Set(current.split(/\s+/).filter((w) => w.length > 3));
    const questionWords = new Set(q.split(/\s+/).filter((w) => w.length > 3));
    if (currentWords.size === 0 || questionWords.size === 0) return false;

    let overlap = 0;
    for (const word of Array.from(currentWords)) {
      if (questionWords.has(word)) overlap++;
    }
    const similarity = overlap / Math.max(currentWords.size, questionWords.size);
    return similarity > 0.5;
  });
}

/**
 * FIX-B: a misconfigured catalog duration (e.g. 5 minutes) makes the engine emit
 * near-identical times (09:00, 09:05, 09:10…). Verified slots are NEVER changed —
 * only THINNED for display, so the patient sees genuinely distinct options.
 */
const MIN_PRESENTABLE_SPACING_MINUTES = 30;

function presentableAlternativeTimes(slots: string[], limit = 6): string[] {
  const out: string[] = [];
  let lastMinutes: number | null = null;
  for (const slot of slots) {
    const m = /T(\d{2}):(\d{2})/.exec(slot);
    if (!m) continue;
    const minutes = Number(m[1]) * 60 + Number(m[2]);
    if (lastMinutes !== null && minutes - lastMinutes < MIN_PRESENTABLE_SPACING_MINUTES) continue;
    out.push(format12h(`${m[1]}:${m[2]}`));
    lastMinutes = minutes;
    if (out.length >= limit) break;
  }
  return out;
}

/** Server-computed Arabic weekday name for a clinic-local calendar date (never the model's). */
function arabicWeekdayForDate(date: string, timeZone: string): string {
  const { weekday } = zonedParts(clinicLocalToInstant(date, '12:00', timeZone), timeZone);
  return ARABIC_WEEKDAYS[weekday] ?? '';
}

/** FIX-A: states that the slot below IS on the day the patient explicitly asked for. */
function requestedDayHonoredNote(preferredDate: string | null | undefined, timeZone: string): string {
  if (!preferredDate) return '';
  return `The patient explicitly asked for ${arabicWeekdayForDate(preferredDate, timeZone)} ${preferredDate} — the slot below IS on that day. `;
}

/**
 * FIX-A: the ONLY place where a DIFFERENT day may be proposed — always with the
 * verified reason (closed/holiday/fully booked). Never a silent day switch.
 */
function alternativeDayNote(params: {
  requestedDate: string;
  dayStatus?: 'closed' | 'holiday' | 'fully_booked';
  nextAvailable?: { date: string; time: string };
  timeZone: string;
  subject: string;
}): string {
  const requestedDay = arabicWeekdayForDate(params.requestedDate, params.timeZone);
  const reason =
    params.dayStatus === 'closed'
      ? `${params.subject} is CLOSED on ${requestedDay} ${params.requestedDate} (working hours/vacation)`
      : params.dayStatus === 'holiday'
        ? `${requestedDay} ${params.requestedDate} is a CLINIC HOLIDAY`
        : `every verified time on ${requestedDay} ${params.requestedDate} is already booked`;
  if (!params.nextAvailable) {
    return (
      `REAL AVAILABILITY: ${reason}, and no alternative day is available in the near future either. ` +
      `Do NOT invent a date/time — say honestly that availability must be confirmed by the clinic and offer human help.`
    );
  }
  const nextDay = arabicWeekdayForDate(params.nextAvailable.date, params.timeZone);
  return (
    `REAL AVAILABILITY: ${reason}. The nearest available day is ${nextDay} ${params.nextAvailable.date} at ${format12h(params.nextAvailable.time)}. ` +
    `Tell the patient the requested day is NOT available AND give the exact reason above, then offer this verified alternative and ask for confirmation. ` +
    `Use the day names EXACTLY as written — NEVER compute weekdays yourself. Do NOT offer any day/time not listed in this note.`
  );
}

/** FIX-B: internal, non-patient-facing data warning attached to the availability note. */
function unrealisticDurationNote(minutes: number | undefined): string {
  if (minutes === undefined) return '';
  return (
    ` INTERNAL DATA NOTE (never mention this to the patient): this service's catalog duration is ${minutes} minutes, ` +
    `so the booking system generates closely-spaced times. Present at most 3 distinct times and do NOT read out the spacing.`
  );
}

export async function handleIncomingMessage(opts: {
  clinicId: string;
  conversationId?: string | null;
  sessionId?: string | null;
  userId?: string | null;
  text: string;
  modelPreference?: string | null;
  onToken?: (chunk: string) => void;
}) {
  const { clinicId, conversationId, sessionId, userId, text, modelPreference, onToken } = opts;

  logEvent('ai_request_started', { clinic_id: clinicId, conversation_id: conversationId, session_id: sessionId, user_id: userId, provider: modelPreference || undefined });

  if (!getProvider()) {
    throw new Error('AI runtime is not configured. Please register an AI provider.');
  }

  if (!conversationId) {
    logEvent('ai_request_failed', { clinic_id: clinicId, session_id: sessionId, user_id: userId, error: 'conversationId is required for AI conversation intelligence' }, 'error');
    throw new Error('conversationId is required for AI conversation intelligence');
  }

  try {
    // Persist the message and read AI settings independently so their database
    // round-trips do not add to the patient-visible wait in series.
    const [userMessageResult, settingsResult] = await Promise.all([
      withTiming('messages.insert_patient', clinicId, () =>
        supabaseAdmin.from('messages').insert([
          {
            conversation_id: conversationId,
            clinic_id: clinicId,
            role: 'patient',
            sender_id: userId,
            content: text,
          },
        ]).select('*').single()
      ),
      withTiming('clinic_ai_settings.select', clinicId, () =>
        supabaseAdmin.from('clinic_ai_settings').select('*').eq('clinic_id', clinicId).limit(1).single()
      ),
    ]);
    const { data: userMsg, error: userMsgError } = userMessageResult;
    if (userMsgError) throw userMsgError;

    const { data: settingsData } = settingsResult;
    if (isBookingStatusInquiry(text)) {
      const receptionState = await withTiming('loadReceptionistConversationState.booking_status', clinicId, () =>
        loadReceptionistConversationState(clinicId, conversationId)
      );
      const appointmentStatus = receptionState?.booking.appointment_status?.toLowerCase();
      const status: 'confirmed' | 'pending_confirmation' | 'not_confirmed' | 'cancelled' | 'unknown' = !receptionState
        ? 'unknown'
        : !receptionState.booking.appointment_id
          ? 'not_confirmed'
          : appointmentStatus === 'confirmed'
            ? 'confirmed'
            : appointmentStatus === 'pending_confirmation' || appointmentStatus === 'tentative'
              ? 'pending_confirmation'
              : appointmentStatus === 'cancelled' || appointmentStatus === 'canceled'
                ? 'cancelled'
                : 'unknown';
      const responseText = bookingStatusReply(status, detectLanguage(text) === 'en' ? 'en' : 'ar');
      const { data: assistantMsg, error: assistantMsgError } = await withTiming('messages.insert_booking_status_reply', clinicId, () =>
        supabaseAdmin.from('messages').insert([{
          conversation_id: conversationId,
          clinic_id: clinicId,
          role: 'assistant',
          content: responseText,
          metadata: { provider: 'deterministic-booking-status', booking_status: status },
        }]).select('*').single()
      );
      if (assistantMsgError) throw assistantMsgError;
      logEvent('booking_status_inquiry_answered', {
        clinic_id: clinicId,
        conversation_id: conversationId,
        status,
      });
      return { userMessage: userMsg, assistantMessage: assistantMsg, citations: [] };
    }

    const confidenceThreshold = Number(
      settingsData?.confidence_threshold ?? settingsData?.safety_controls?.confidence_threshold ?? 0.65
    );
    const probableFastIntent = classifyIntentFastPath(text);
    const probableFastSkipRag = Boolean(
      probableFastIntent && (
        shouldSkipClinicRag(probableFastIntent.intent, probableFastIntent.fastPath) ||
        probableFastIntent.intent === 'urgent_signal' ||
        probableFastIntent.intent === 'human_handoff'
      )
    );
    // On turns that need both semantic classification and knowledge retrieval,
    // overlap those independent jobs instead of making RAG wait for the model.
    const prefetchedContextPromise = probableFastSkipRag
      ? Promise.resolve(null)
      : withTiming('retrieveContext.prefetch', clinicId, () => retrieveContext(
          clinicId,
          text,
          5,
          MAX_CONTEXT_TOKENS,
          Number(settingsData?.confidence_threshold ?? settingsData?.safety_controls?.confidence_threshold ?? HALLUCINATION_CONFIDENCE_THRESHOLD),
        ));
    const [intelligence, prefetchedContext] = await Promise.all([
      withTiming('analyzeAndPersistMessage', clinicId, () =>
        analyzeAndPersistMessage(supabaseAdmin, {
          clinicId,
          conversationId,
          text,
          confidenceThreshold,
        })
      ),
      prefetchedContextPromise,
    ]);

    // --- Handoff Integrity Check ---
    if (intelligence.shouldHandoff) {
      await withTiming('updateConversationState.handoff', clinicId, () =>
        updateConversationState(conversationId, 'awaiting_staff', clinicId)
      );
      await withTiming('notifyStaffForHandoff', clinicId, () => notifyStaffForHandoff(clinicId, conversationId));
      logEvent('ai_handoff_triggered', { clinic_id: clinicId, conversation_id: conversationId, reason: intelligence.intent });
      // P0 FIX: the patient must ALWAYS receive a reply. Emergencies get
      // explicit urgent-care instructions; human-handoff requests get an
      // acknowledgment. The reply is persisted so the transcript matches.
      const handoffReply = await withTiming('persistHandoffReply', clinicId, () => persistHandoffReply({
        supabase: supabaseAdmin,
        clinicId,
        conversationId,
        intent: intelligence.intent,
      }));
      return {
        userMessage: userMsg,
        assistantMessage: {
          id: handoffReply.persistedId ?? '',
          conversation_id: conversationId,
          clinic_id: clinicId,
          role: 'assistant' as const,
          content: handoffReply.content,
          created_at: new Date().toISOString(),
          metadata: { handoff: true, emergency: handoffReply.emergency },
        },
        citations: [],
      };
    }

    // --- Conversational Memory & Context ---
    // Security: Moderate user input before processing
    try {
      await withTiming('moderateUserPrompt', clinicId, () => moderateUserPrompt(text));
    } catch (error) {
      if (error instanceof ContentFlaggedError) {
        // Stop processing if content is flagged, but don't crash.
        return null;
      }
    }

    // --- Clinic Operating Data (source of truth, scoped to THIS clinic) ---
    // Read the actual services/providers/assignments offered by this clinic so
    // the AI can recommend/correct/complete bookings even when the Knowledge
    // Base is empty. Cross-clinic leakage is impossible: every query is
    // filtered by clinic_id.
    const [operatingData, clinicProfile] = await Promise.all([
      withTiming('loadClinicOperatingData', clinicId, () => loadClinicOperatingData(clinicId)),
      withTiming('loadClinicProfile', clinicId, () => loadClinicProfile(clinicId)),
    ]);
    // Authoritative clinic identity/profile from the `clinics` table. This is
    // the ONLY source of the clinic's real name/address/phone — never inferred
    // from the patient's location or invented by the model. It is resolved
    // BEFORE the hours because its IANA timezone drives them (F2): the server
    // clock is UTC on Vercel while the clinic lives in Asia/Hebron (UTC+3).
    //
    // PERF: workingHours needs clinicProfile.timezone (a real dependency), but
    // receptionState and bookingPolicy depend only on clinicId/conversationId,
    // so all three run concurrently instead of three sequential DB round-trips
    // across the US↔EU hop. The booking flow is unchanged — same values, just
    // fetched in parallel.
    const [workingHours, receptionState, bookingPolicy, rawHistory] = await Promise.all([
      withTiming('loadClinicWorkingHours', clinicId, () => loadClinicWorkingHours(clinicId, clinicProfile.timezone)),
      withTiming('loadReceptionistConversationState', clinicId, () => loadReceptionistConversationState(clinicId, conversationId)),
      withTiming('getChatBookingPolicy', clinicId, async () => {
        try {
          return await getChatBookingPolicy(clinicId);
        } catch {
          // Policy lookup must never take down the chat turn; fall back to
          // a local-only policy (no Google Calendar) on failure.
          return {
            checkGoogleCalendar: false,
            requirePhone: true,
            createGoogleCalendarEvent: false,
          };
        }
      }),
      withTiming('getConversationHistory', clinicId, () => getConversationHistory(conversationId, 10)),
    ]);
    const clinicInfo = buildClinicInfo(clinicProfile, text);

    // ─── STEP 2→3 bridge: understand this message, merge into the reception
    //     state, persist incrementally, and resolve names → REAL ids. ───
    let currentState = receptionState;
    const explicitBookingThisTurn =
      intelligence.intent === 'appointment_booking' || intelligence.intent === 'appointment_reschedule';
    const patientMessages = rawHistory.filter((message) => message.role === 'patient');
    let lastBookingRequestIndex = -1;
    patientMessages.forEach((message, index) => {
      if (classifyIntentFastPath(message.content)?.intent === 'appointment_booking') {
        lastBookingRequestIndex = index;
      }
    });
    const lastAssistantReply = [...rawHistory].reverse().find((message) => message.role === 'assistant')?.content ?? '';
    const replyingToPatientNameQuestion = assistantAskedForPatientName(lastAssistantReply);
    const affirmativeFollowUpToBooking = Boolean(
      containsConfirmationWord(text) &&
      lastBookingRequestIndex >= 0 &&
      assistantAskedForBookingConsent(lastAssistantReply)
    );
    const activeBookingContext = Boolean(
      explicitBookingThisTurn ||
      currentState?.booking_intent ||
      ['BOOKING', 'AWAITING_BOOKING_CONFIRMATION'].includes(currentState?.state ?? '') ||
      affirmativeFollowUpToBooking
    );
    let availabilityPreferencesChangedThisTurn = false;
    const availabilityTimesInquiryThisTurn = isAvailabilityTimesInquiry(text);
    // STEP 5 — discovery intent is PER-TURN: only this message's explicit ask
    // ("وين عيادة ثانية؟") triggers Network Discovery Mode. The persisted
    // network_discovery_agreed flag stays as history but never re-triggers
    // clinic lists on later unrelated turns.
    let turnDiscoveryAgreed: boolean | null = null;
    if (currentState) {
      const understanding = understandMessage(text, {
        now: new Date(),
        timeZone: clinicProfile?.timezone ?? undefined,
      });
      turnDiscoveryAgreed = understanding.network_discovery_agreed ?? null;
      currentState = applyUnderstandingToState(currentState, understanding);
      if (activeBookingContext) currentState.booking_intent = true;
      if (
        availabilityTimesInquiryThisTurn &&
        !understanding.preferred_time_range &&
        !understanding.preferred_time_options
      ) {
        currentState.preferred_time_range = null;
        currentState.preferred_time_options = null;
        await saveConversationContextTimed(clinicId, conversationId, {
          preferred_time_range: null,
          preferred_time_options: null,
        });
      }
      availabilityPreferencesChangedThisTurn = availabilityPreferencesChanged(receptionState, currentState);
      if (currentState.booking.slot && (availabilityPreferencesChangedThisTurn || availabilityTimesInquiryThisTurn)) {
        currentState.booking.slot = null;
        await persistReceptionistSlotTimed(clinicId, conversationId, {
          slot: null,
          slot_start: null,
          slot_end: null,
          alternatives: [],
          patient_confirmed_booking: false,
        });
      }
      if (Object.keys(understanding).length > 0 || activeBookingContext) {
        await saveConversationContextTimed(clinicId, conversationId, {
          ...understanding,
          ...(activeBookingContext ? { booking_intent: true } : {}),
        } as unknown as ConversationContext);
      }
      const explicitServiceHint =
        extractRequestedServiceFromText(text) ??
        intelligence.appointment?.requestedService ??
        currentState.requested_service;
      const explicitlyNamedService =
        matchServiceByName(text, operatingData.services) ??
        (activeBookingContext ? resolveBookingServiceHint(explicitServiceHint, operatingData.services) : undefined);
      if (
        explicitlyNamedService &&
        (currentState.booking.service_id !== explicitlyNamedService.id ||
          currentState.recommended_service_id !== explicitlyNamedService.id)
      ) {
        const selectedServiceChanged = currentState.booking.service_id !== explicitlyNamedService.id;
        currentState.recommended_service_id = explicitlyNamedService.id;
        currentState.booking.service_id = explicitlyNamedService.id;
        currentState.requested_service = explicitlyNamedService.name;
        if (selectedServiceChanged) currentState.booking.slot = null;
        await persistReceptionistSlotTimed(clinicId, conversationId, {
          service_id: explicitlyNamedService.id,
          ...(selectedServiceChanged ? { slot: null } : {}),
          patient_confirmed_booking: false,
        });
        await saveConversationContextTimed(clinicId, conversationId, {
          requested_service: explicitlyNamedService.name,
          booking_intent: true,
        });
      }

      // Recover fields from the recent patient turns when older conversations
      // contain the details in chat history but the receptionist state missed
      // them. This remains gated by an explicit booking context/consent question;
      // availability is rechecked below before the existing booking action runs.
      if (activeBookingContext) {
        const recoveryMessages = lastBookingRequestIndex >= 0
          ? patientMessages.slice(lastBookingRequestIndex)
          : explicitBookingThisTurn
            ? [{ role: 'patient' as const, content: text }]
            : [];
        for (const message of recoveryMessages) {
          const historicalUnderstanding = understandMessage(message.content, {
            now: new Date(),
            timeZone: clinicProfile?.timezone ?? undefined,
          });
          currentState = applyUnderstandingToState(currentState, historicalUnderstanding);

          const historicalAppointment = detectConversationIntelligence(message.content).appointment;
          const historicalName = normalizeBookingPatientName(historicalAppointment.patientName) ??
            normalizeBookingPatientName(extractPatientNameFromBookingReply(
              message.content,
              message.content === text && (
                replyingToPatientNameQuestion ||
                (!currentState.booking.patient_name?.trim() && Boolean(currentState.booking.slot))
              ),
            ));
          if (historicalName) currentState.booking.patient_name = historicalName;
          if (historicalAppointment.phone) currentState.booking.phone = historicalAppointment.phone;
          if (historicalAppointment.email) currentState.booking.email = historicalAppointment.email;

          const historicalServiceHint =
            extractRequestedServiceFromText(message.content) ?? historicalAppointment.requestedService;
          const historicalService = resolveBookingServiceHint(historicalServiceHint, operatingData.services);
          if (historicalService) {
            currentState.booking.service_id = historicalService.id;
            currentState.recommended_service_id = historicalService.id;
            currentState.requested_service = historicalService.name;
          }
        }
        currentState.booking_intent = true;
      }

      // Resolve requested names against THIS clinic's real operating data.
      // null = no match or ambiguous → the assistant asks for clarification.
      if (!currentState.recommended_service_id && currentState.requested_service) {
        const svc = resolveBookingServiceHint(currentState.requested_service, operatingData.services) ??
          resolveServiceByName(currentState.requested_service, operatingData);
        if (svc) {
          currentState.booking.service_id = svc.id;
          currentState.recommended_service_id = svc.id;
          currentState.requested_service = svc.name;
        }
      }
      if (!currentState.recommended_provider_id && currentState.preferred_provider) {
        const prov = resolveProviderByName(currentState.preferred_provider, operatingData);
        if (prov) currentState.recommended_provider_id = prov.id;
      }
      // UNIFIED SAVE PATH — deterministic SERVICE resolution (no LLM). The
      // public "request service" button always books a real service chosen from
      // the catalog; the chat path previously depended on the model storing
      // `recommended_service_id`. Resolve and persist a real catalog service
      // here so availability and the confirmation capsule share the same id.
      if (!currentState.recommended_service_id) {
        const serviceHint =
          extractRequestedServiceFromText(text) ??
          currentState.requested_service ??
          intelligence.appointment?.requestedService ??
          null;
        const svc = serviceHint ? resolveBookingServiceHint(serviceHint, operatingData.services) : undefined;
        if (svc) {
          currentState.booking.service_id = svc.id;
          currentState.recommended_service_id = svc.id;
          currentState.requested_service = svc.name;
          await persistReceptionistSlotTimed(clinicId, conversationId, { service_id: svc.id });
          logEvent('receptionist_service_resolved_by_name', {
            clinic_id: clinicId,
            conversation_id: conversationId,
            service_id: svc.id,
            hint: serviceHint,
          });
        }
      }
    }

    // --- REAL availability resolution (grounded booking) ---
    // Resolve slots only on an explicit booking/reschedule turn or a follow-up
    // in an active, uncompleted booking state. Informational turns never reach
    // the calendar, even when old booking context remains on the conversation.
    let availabilityNote: string | null = null;
    let availabilityFailureSource: string | null = null;
    // An active pending state means the patient already agreed to book and has
    // a service selected. It is deliberately ignored for informational intents.
    const pendingFollowUpIntent =
      intelligence.intent === 'unknown' ||
      intelligence.intent === 'appointment_booking' ||
      intelligence.intent === 'appointment_reschedule' ||
      (intelligence.intent === 'general_question' && availabilityTimesInquiryThisTurn);
    const bookingPendingFollowUp = Boolean(
      currentState &&
      pendingFollowUpIntent &&
      !currentState.booking.appointment_id &&
      (currentState.booking_intent === true || currentState.state === 'BOOKING' || currentState.state === 'AWAITING_BOOKING_CONFIRMATION') &&
      (currentState.booking.service_id || currentState.recommended_service_id)
    );
    const bookingSignal = explicitBookingThisTurn || bookingPendingFollowUp;
    const needsRealSlot =
      bookingSignal &&
      currentState &&
      currentState.recommended_service_id &&
      !currentState.booking.slot &&
      currentState.state !== 'COMPLETED';

    if (needsRealSlot) {
      try {
        // Provider may be unknown when the patient didn't name a doctor —
        // resolve the first eligible provider for THIS service automatically.
        let providerId = currentState!.recommended_provider_id as string | undefined;
        if (!providerId) {
          providerId = (await withTiming('resolveFirstProviderForService', clinicId, () =>
            resolveFirstProviderForService(clinicId, currentState!.recommended_service_id as string)
          )) ?? undefined;
          if (providerId && currentState) currentState.recommended_provider_id = providerId;
        }
        if (!providerId) {
          // FIX-2: no eligible provider → derive clinic-level slots from the
          // clinic's aggregated hours (multi-shift aware) so the patient still
          // gets a REAL, honest proposal + interactive card instead of a handoff.
          const clinicLevel = await withTiming('findClinicLevelSlots', clinicId, () => findClinicLevelSlots({
            clinicId,
            serviceId: currentState!.recommended_service_id as string,
            timeZone: clinicProfile?.timezone ?? undefined,
            preferredDate: currentState!.preferred_date ?? undefined,
            preferredTimeRange: currentState!.preferred_time_range ?? undefined,
            preferredTimeOptions: currentState!.preferred_time_options ?? undefined,
            checkGoogleCalendar: bookingPolicy.checkGoogleCalendar,
          }));
          if (clinicLevel.found && clinicLevel.slot) {
            await persistReceptionistSlotTimed(clinicId, conversationId, {
              slot: clinicLevel.slot,
              slot_start: clinicLevel.slotStart ?? clinicLevel.slot,
              slot_end: clinicLevel.slotEnd ?? clinicLevel.slot,
              service_id: clinicLevel.serviceId,
            });
            if (currentState) currentState.booking.slot = clinicLevel.slot;
            const noteZone = clinicProfile?.timezone ?? 'Asia/Jerusalem';
            const slotWeekday = zonedParts(clinicLocalToInstant(clinicLevel.date ?? '', '12:00', noteZone), noteZone).weekday;
            const altTimes = (clinicLevel.alternatives ?? [])
              .map((alt) => /T(\d{2}:\d{2})/.exec(alt)?.[1])
              .filter((t): t is string => Boolean(t))
              .slice(0, 6)
              .map((t) => format12h(t));
            // Fix [2]: Arabic day name ONLY. Emitting "Saturday (السبت)" made the model
            // echo "السبت (السبت)" when answering in Arabic. Fix [3]: 12-hour display.
            availabilityNote =
              `REAL AVAILABILITY (clinic-level, from the booking system): the earliest available time is ` +
              `${ARABIC_WEEKDAYS[slotWeekday]} ${clinicLevel.date} at ${format12h(clinicLevel.time)} clinic-local. ` +
              `Other VERIFIED same-day options: ${altTimes.length > 0 ? altTimes.join(', ') : 'none'}. ` +
              `Present the earliest time and ask for confirmation; a staff member will be assigned at the clinic. ` +
              `Use the day name EXACTLY as written here — NEVER compute weekdays yourself. Do NOT offer any time not listed in this note.`;
            logEvent('receptionist_clinic_level_slot_resolved', {
              clinic_id: clinicId,
              conversation_id: conversationId,
              slot: clinicLevel.slot,
            });
          } else if (clinicLevel.requestedDateUnavailable) {
            // FIX-A: the requested day had NOTHING — explain WHY (closed / full)
            // and offer the first REAL day after it. Never a silent day switch.
            const noteZone = clinicProfile?.timezone ?? 'Asia/Jerusalem';
            availabilityNote = alternativeDayNote({
              requestedDate: currentState!.preferred_date as string,
              dayStatus: clinicLevel.dayStatus,
              nextAvailable: clinicLevel.nextAvailable,
              timeZone: noteZone,
              subject: 'the clinic',
            });
          } else if (clinicLevel.reason === 'error') {
            availabilityFailureSource = clinicLevel.failureSource ?? 'local_scheduling';
            availabilityNote =
              'REAL AVAILABILITY could not be checked because the local scheduling system returned an error. Do NOT invent or offer dates or times. Apologize briefly and say the imaging team must verify availability.';
          } else {
            availabilityNote =
              'REAL AVAILABILITY: no provider is currently scheduled for this service in the booking system. ' +
              'Do NOT invent a slot. Tell the patient availability must be confirmed by the clinic and offer to take their contact details.';
          }
        } else {
        const availability = await withTiming('findEarliestAvailableSlot', clinicId, () => findEarliestAvailableSlot({
          clinicId,
          providerId: currentState!.recommended_provider_id as string,
          serviceId: currentState!.recommended_service_id as string,
          preferredDate: currentState!.preferred_date ?? undefined,
          preferredTimeRange: currentState!.preferred_time_range ?? undefined,
          preferredTimeOptions: currentState!.preferred_time_options ?? undefined,
          timeZone: clinicProfile?.timezone ?? undefined,
          checkGoogleCalendar: bookingPolicy.checkGoogleCalendar,
        }));
        if (availability.found) {
          await persistReceptionistSlotTimed(clinicId, conversationId, {
            slot: availability.slot,
            slot_start: availability.slotStart ?? availability.slot,
            slot_end: availability.slotEnd ?? availability.slot,
            provider_id: availability.providerId,
            service_id: availability.serviceId,
          });
          if (currentState) {
            currentState.booking.slot = availability.slot;
          }
          // Fix [1]: day name computed SERVER-SIDE from real data — the model
          // must never compute weekdays itself (it hallucinated "الجمعة" for a Saturday).
          // Fix [3]: verified same-day alternatives replace the old "9:00 only" ban.
          // FIX-A: the requested day is stated explicitly, and the same-day
          // alternatives are THINNED (FIX-B) when the catalog duration is absurd.
          const noteZone = clinicProfile?.timezone ?? 'Asia/Jerusalem';
          const slotWeekday = zonedParts(clinicLocalToInstant(availability.date, '12:00', noteZone), noteZone).weekday;
          const altTimes = presentableAlternativeTimes(availability.alternatives ?? []);
          const requestedTimeNote = availability.requestedTimeUnavailable
            ? `The requested time did not match any available slot. Offer only these verified same-day alternatives and ask whether one works; do NOT say the day is fully booked. `
            : '';
          // Fix [2]/[3]: Arabic-only day name + 12-hour display (same as the clinic-level path).
          availabilityNote =
            `REAL AVAILABILITY (queried from the booking system): ` +
            requestedTimeNote +
            requestedDayHonoredNote(currentState?.preferred_date, noteZone) +
            `the earliest available slot is ` +
            `${ARABIC_WEEKDAYS[slotWeekday]} ${availability.date} at ${format12h(availability.time)} clinic-local ` +
            `with the recommended provider. Other VERIFIED same-day options: ${altTimes.length > 0 ? altTimes.join(', ') : 'none'}. ` +
            `Present the earliest slot and ask for confirmation to book it; you may also offer up to 3 of the verified alternatives. ` +
            `Use the day name EXACTLY as written here — NEVER compute weekdays yourself. Do NOT offer any time not listed in this note.` +
            unrealisticDurationNote(availability.unrealisticDurationMinutes);
          logEvent('receptionist_real_slot_resolved', {
            clinic_id: clinicId,
            conversation_id: conversationId,
            slot: availability.slot,
            provider_id: availability.providerId,
          });
        } else {
          if (availability.reason === 'error') {
            availabilityFailureSource = availability.failureSource ?? 'local_scheduling';
          }
          availabilityNote = availability.reason === 'error'
            ? availability.message
              ? `REAL AVAILABILITY could not be checked. Tell the patient exactly: "${availability.message}". Do NOT invent or offer dates or times.`
              : 'REAL AVAILABILITY could not be checked because the local scheduling system returned an error. Do NOT invent or offer dates or times. Apologize briefly and say the imaging team must verify availability.'
            : `REAL AVAILABILITY check found no available slot for the recommended provider in the near future. Do NOT invent a date/time. Tell the patient that availability needs to be confirmed and offer to hand off to the clinic reception.`;
          logEvent('receptionist_real_slot_empty', {
            clinic_id: clinicId,
            conversation_id: conversationId,
            reason: availability.reason,
            message: availability.message ?? null,
          });
          if (availability.requestedDateUnavailable && availability.reason !== 'error' && currentState?.preferred_date) {
            // FIX-A: the patient's requested day had NOTHING — state the verified
            // reason (closed / holiday / fully booked) and offer the first REAL
            // day after it. Never a silent day switch, never an invented slot.
            const noteZone = clinicProfile?.timezone ?? 'Asia/Jerusalem';
            availabilityNote = alternativeDayNote({
              requestedDate: currentState.preferred_date,
              dayStatus: availability.dayStatus,
              nextAvailable: availability.nextAvailable,
              timeZone: noteZone,
              subject: 'this service',
            });
          }
        }
        }
      } catch (err) {
        availabilityFailureSource = 'local_scheduling';
        logEvent('receptionist_real_slot_error', {
          clinic_id: clinicId,
          conversation_id: conversationId,
          error: err instanceof Error ? err.message : String(err),
        }, 'error');
        availabilityNote =
          `The availability system is temporarily unavailable. Do NOT invent a date/time; ` +
          `tell the patient we could not retrieve slots right now and offer human help.`;
      }

      if (availabilityFailureSource) {
        const patientName = currentState.booking.patient_name?.trim()
          || intelligence.appointment.patientName?.trim()
          || extractPatientNameFromBookingReply(text, replyingToPatientNameQuestion)
          || '';
        const patientPhone = currentState.booking.phone?.trim() || intelligence.appointment.phone?.trim() || '';
        const requestedServiceId = currentState.recommended_service_id;
        const requestedServiceName = operatingData.services.find((service) => service.id === requestedServiceId)?.name ?? 'موعد';
        let pendingLeadSaved = false;

        if (patientName && patientPhone && requestedServiceId) {
          try {
            await withTiming('persistPendingBookingLead', clinicId, () => persistPendingBookingLead({
              clinicId,
              conversationId,
              name: patientName,
              phone: patientPhone,
              serviceId: requestedServiceId,
              serviceName: requestedServiceName,
              requestedDate: currentState.preferred_date,
              requestedTime: currentState.preferred_time_range?.from ?? currentState.preferred_time_options?.[0] ?? null,
              failureSource: availabilityFailureSource,
            }));
            pendingLeadSaved = true;
            await withTiming('updateConversationState.availability_handoff', clinicId, () =>
              updateConversationState(conversationId, 'awaiting_staff', clinicId)
            ).catch((err) => {
              logEvent('booking_availability_handoff_state_failed', {
                clinic_id: clinicId,
                conversation_id: conversationId,
                error: err instanceof Error ? err.message : String(err),
              }, 'warn');
            });
            await withTiming('notifyStaffForHandoff', clinicId, () => notifyStaffForHandoff(clinicId, conversationId)).catch((err) => {
              logEvent('booking_availability_staff_notification_failed', {
                clinic_id: clinicId,
                conversation_id: conversationId,
                error: err instanceof Error ? err.message : String(err),
              }, 'warn');
            });
            logEvent('booking_availability_fallback_activated', {
              clinic_id: clinicId,
              conversation_id: conversationId,
              failure_source: availabilityFailureSource,
              pending_lead_saved: true,
            }, 'warn');
          } catch (err) {
            logEvent('booking_availability_pending_lead_failed', {
              clinic_id: clinicId,
              conversation_id: conversationId,
              failure_source: availabilityFailureSource,
              error: err instanceof Error ? err.message : String(err),
            }, 'error');
          }
        }

        availabilityNote = pendingLeadSaved
          ? `REAL AVAILABILITY FAILED (${availabilityFailureSource}). A pending booking lead with the patient's name, phone, service, and request details has been saved and reception has been notified. Do NOT say "try later". Tell the patient exactly: "سأسجل طلبك ورقم هاتفك، وسيتواصل معك فريق الاستقبال لتأكيد الموعد." Do NOT claim that an appointment is confirmed.`
          : patientName && patientPhone
            ? `REAL AVAILABILITY FAILED (${availabilityFailureSource}) and the Pending Lead database write failed. The patient's contact is already present; do NOT ask for it again and do NOT claim that a lead was saved. Do NOT say "try later" or invent a time. Tell the patient the team will receive the request from this conversation and confirm the appointment; do not claim the appointment is confirmed.`
            : `REAL AVAILABILITY FAILED (${availabilityFailureSource}). Do NOT say "try later" and do NOT invent or confirm a time. If the patient's name or phone is missing, ask only for the missing contact detail(s). Once both are provided, save the service/request and contact as a pending booking lead, notify reception, and tell the patient exactly: "سأسجل طلبك ورقم هاتفك، وسيتواصل معك فريق الاستقبال لتأكيد الموعد."`;
      }
    }

    // Booking confirmation is a deterministic UI action now. Text such as
    // «نعم» must never create an appointment; the public confirmation endpoint
    // performs the final availability check and saves the booking.
    let bookingNote: string | null = null;
    const postTurnState = currentState ?? receptionState;
    const hasBookingSignal = Boolean(
      postTurnState &&
      !postTurnState.booking.appointment_id &&
      (postTurnState.booking_intent ||
        postTurnState.booking.service_id ||
        postTurnState.recommended_service_id ||
        postTurnState.booking.slot)
    );
    if (postTurnState && hasBookingSignal) {
      const requestedService = postTurnState.booking.service_id ?? postTurnState.recommended_service_id;
      if (!postTurnState.booking.service_id && requestedService) {
        postTurnState.booking.service_id = requestedService;
      }
      if (!postTurnState.booking.provider_id && postTurnState.recommended_provider_id) {
        postTurnState.booking.provider_id = postTurnState.recommended_provider_id;
      }
      if (!postTurnState.booking.provider_id && postTurnState.booking.service_id) {
        const autoProvider = await withTiming('resolveFirstProviderForService', clinicId, () =>
          resolveFirstProviderForService(clinicId, postTurnState.booking.service_id as string)
        );
        if (autoProvider) {
          postTurnState.booking.provider_id = autoProvider;
          postTurnState.recommended_provider_id = autoProvider;
        }
      }

      const appointment = intelligence.appointment;
      const bookingReplyName =
        !postTurnState.booking.patient_name &&
        postTurnState.booking.slot &&
        (
          postTurnState.state === 'BOOKING' ||
          (
            clinicProfile?.activityType?.toLowerCase() === 'clinic' &&
            (
              postTurnState.booking_intent ||
              postTurnState.booking.service_id ||
              postTurnState.recommended_service_id
            )
          )
        )
          ? extractPatientNameFromBookingReply(
              text,
              replyingToPatientNameQuestion || Boolean(postTurnState.booking.slot),
            )
          : null;
      const normalizedPatientName = normalizeBookingPatientName(appointment?.patientName) ??
        normalizeBookingPatientName(bookingReplyName);
      if (!postTurnState.booking.patient_name && normalizedPatientName) {
        postTurnState.booking.patient_name = normalizedPatientName;
      }
      if (appointment?.phone) postTurnState.booking.phone = appointment.phone;
      if (appointment?.email) postTurnState.booking.email = appointment.email;

      const readyToReview = Boolean(
        postTurnState.booking.service_id &&
        postTurnState.booking.provider_id &&
        postTurnState.booking.slot &&
        postTurnState.booking.patient_name?.trim() &&
        postTurnState.booking.phone?.trim()
      );
      if (readyToReview) postTurnState.state = 'BOOKING';
      postTurnState.patient_confirmed_booking = false;
      await persistReceptionistSlotTimed(clinicId, conversationId, {
        ...(postTurnState.booking.service_id ? { service_id: postTurnState.booking.service_id } : {}),
        ...(postTurnState.booking.provider_id ? { provider_id: postTurnState.booking.provider_id } : {}),
        ...(postTurnState.booking.slot ? { slot: postTurnState.booking.slot } : {}),
        ...(postTurnState.booking.patient_name ? { patient_name: postTurnState.booking.patient_name } : {}),
        ...(postTurnState.booking.phone ? { phone: postTurnState.booking.phone } : {}),
        ...(postTurnState.booking.email ? { email: postTurnState.booking.email } : {}),
        state: postTurnState.state,
        patient_confirmed_booking: false,
      });
      if (readyToReview) {
        bookingNote =
          'The patient details are complete. The interface will show a booking confirmation card with Confirm and Edit buttons. Do not ask for another confirmation, do not ask for details already present, and do not claim that the booking has been saved.';
      }
    }
    // STEP 5 — Network Discovery Mode: computed ONLY when the patient
    // explicitly asked for alternatives. Prompt-only (never persisted).
    const discoveryGuidance = await withTiming('buildDiscoveryGuidance', clinicId, () => buildDiscoveryGuidance({
      // Per-turn intent ONLY («وين عيادة ثانية؟» in THIS message). The persisted
      // flag stays as history and must never re-trigger clinic lists later.
      agreed: turnDiscoveryAgreed,
      patientCity: currentState?.patient_location?.city ?? null,
      requestedService: currentState?.requested_service ?? null,
      currentClinicName: clinicInfo.name ?? null,
    }));
    const promptReceptionState: ReceptionistConversationState | null = currentState
      ? {
          ...currentState,
          booking_issue: [bookingNote, availabilityNote].filter(Boolean).join('\n') || null,
          specialty_guidance: currentState.specialty_guidance ?? null,
          discovery_guidance: discoveryGuidance,
        }
      : null;

    // Retrieve conversation history and summarize if needed
    const history = summarizeHistory(
      replaceClinicSlugInHistory(rawHistory, clinicProfile?.slug, clinicInfo.name),
      MAX_HISTORY_TOKENS
    );

    // Check for repeated questions
    if (hasRecentSimilarQuestion(rawHistory, text)) {
      logEvent('repeated_question_detected', { clinic_id: clinicId, conversation_id: conversationId });
    }

    // --- Retrieval-Augmented Generation ---
    // Retrieve relevant context from the knowledge base.
    // retrieveContext may return either a legacy array of RetrievalResult
    // (backward-compatible callers) or a full AssembledContext object.
    //
    // PERF: operational questions with authoritative structured data need no
    // knowledge-base round trip. Keep RAG for medical/detail and clinic-policy
    // questions; simple service/contact questions skip only when the classifier
    // resolved them through its deterministic fast path.
    const configuredConfidenceThreshold = Number(
      settingsData?.confidence_threshold ?? settingsData?.safety_controls?.confidence_threshold ?? HALLUCINATION_CONFIDENCE_THRESHOLD
    );
    const skipRagForFastPath = shouldSkipClinicRag(intelligence.intent, intelligence.semanticFastPath);
    const retrieved = skipRagForFastPath
      ? ({
          chunks: [],
          citations: [],
          totalTokens: 0,
          truncated: false,
          hasConflictingContext: false,
        } as AssembledContext)
      : prefetchedContext ?? await withTiming('retrieveContext', clinicId, () => retrieveContext(clinicId, text, 5, MAX_CONTEXT_TOKENS, configuredConfidenceThreshold));
    // When the active provider has no embedding support (e.g. local Ollama),
    // keyword-only retrieval scores are naturally lower, so lower the
    // effective threshold to match contextRetrieval's behavior.
    const effectiveConfidenceThreshold = getProvider()?.embed
      ? configuredConfidenceThreshold
      : Math.min(configuredConfidenceThreshold, 0.45);

    // Normalize the return value into a consistent shape.
    let contextForPrompt: RetrievalResult[];
    let citations: SourceCitation[] = [];
    let contextTokens = 0;
    let contextTruncated = false;

    if (Array.isArray(retrieved)) {
      // Legacy: plain array of RetrievalResult
      contextForPrompt = retrieved;
    } else {
      // New: AssembledContext with chunks, citations, and metadata
      contextForPrompt = retrieved.chunks?.map((chunk) => chunk.result || {
        id: chunk.citation.chunkId,
        document_id: chunk.citation.documentId,
        chunk_index: chunk.citation.chunkIndex,
        content: chunk.content,
        similarity: chunk.citation.confidenceScore,
        confidenceScore: chunk.citation.confidenceScore,
        type: 'unstructured',
      }) || [];
      citations = retrieved.citations || [];
      contextTokens = retrieved.totalTokens || 0;
      contextTruncated = retrieved.truncated || false;
    }

    // --- Hallucination Prevention ---
    // Check if we have sufficient confidence in the retrieved context
    const maxConfidence = citations.length > 0
      ? Math.max(...citations.map((citation) => citation.confidenceScore))
      : contextForPrompt.length > 0
        ? Math.max(...contextForPrompt.map((chunk) => chunk.confidenceScore ?? chunk.rankingScore ?? chunk.similarity ?? 0))
        : 0;

    const isAssembledContext = !Array.isArray(retrieved);
    const hasSufficientContext = !isAssembledContext || (
      maxConfidence >= effectiveConfidenceThreshold &&
      !(retrieved as AssembledContext).hasConflictingContext
    );

    if (!hasSufficientContext && !skipRagForFastPath) {
      // RAG failed/insufficient. But NOT every message needs RAG.
      // Clinic-specific intents (pricing, services, location, hours, insurance) MUST NOT
      // guess without knowledge. General/unknown/complaint/greeting intents should
      // proceed to the LLM with a context-absence note (the LLM decides what to answer).
      const clinicSpecificIntent = ['pricing_inquiry', 'insurance_inquiry', 'services_inquiry', 'clinic_hours', 'location', 'appointment_booking', 'appointment_cancellation', 'appointment_reschedule'].includes(intelligence.intent);
      const lowConfidence = maxConfidence < effectiveConfidenceThreshold;
      // An empty Knowledge Base must NOT short-circuit a conversation. Operative
      // intents (booking, complaints, questions) always proceed to the LLM, and
      // service/provider inquiries can be answered from the DB operating data.
      // Only genuinely clinic-specific fact inquiries with NO KB and NO operating
      // data fall back to the honest "unavailable" template.
      const operativeIntent = OPERATIVE_CONVERSATION_INTENTS.has(intelligence.intent);
      // SAFETY-NET (not primary NLP): a concrete treatment/booking desire must
      // NEVER dead-end in the honest-unavailable template just because RAG
      // confidence was low or the operating-data snapshot failed to load.
      // The LLM path handles it semantically with real clinic data or a safe
      // general answer — product rule: «بدي اعمل تقويم» ≠ «غير متوفرة».
      const treatmentDesire = expressesTreatmentDesire(text);

      if (clinicSpecificIntent && lowConfidence && !operativeIntent && !operatingData.usable && !treatmentDesire) {
        // Explicit "I don't know" for clinic facts — gender-neutral + actionable.
        const unavailableResponse = unavailableReply(detectLanguage(text) === 'ar' ? 'ar' : 'en');
        const { data: assistantMsg, error: assistantMsgError } = await withTiming('messages.insert_rag_fallback', clinicId, () =>
          supabaseAdmin.from('messages').insert([{
          conversation_id: conversationId,
          clinic_id: clinicId,
          role: 'assistant',
          content: unavailableResponse,
          metadata: {
            provider: 'rag-fallback',
            citations: [],
            confidence: maxConfidence,
            has_sufficient_context: false,
            reason: 'clinic_fact_unavailable',
          },
        }]).select('*').single()
        );
        if (assistantMsgError) throw assistantMsgError;
        return { userMessage: userMsg, assistantMessage: assistantMsg, citations };
      }

      // For general/complaint/greeting/unknown intents, proceed to the LLM.
      // We pass empty context — the AI may answer from its general knowledge
      // or ask clarifying questions, without showing RAG errors.
      const emptyContextForPrompt: RetrievalResult[] = [];
      const emptyCitations: SourceCitation[] = [];
      const promptOptionsWithoutContext = {
        confidenceThreshold: effectiveConfidenceThreshold,
        operatingData,
        activityType: clinicProfile?.activityType ?? null,
        workingHours,
        receptionistState: promptReceptionState,
        clinicInfo,
        safetyRules: [
          'Never provide a medical diagnosis.',
          'Never prescribe medication or recommend specific dosages.',
          'For any urgent or emergency concern, advise the patient to seek immediate professional care.',
          'Do not guess or fabricate clinic-specific information.',
        ],
        answerBoundaries: [
          'Answer general questions naturally.',
          'For patient complaints, respond with empathy and ask useful clarifying questions (one or two at a time).',
          'DO NOT claim medical diagnosis certainty.',
          'If the patient asks about clinic-specific details you do not have, say so honestly and offer human assistance.',
        ],
        handoffConditions: [
          'Hand off to a human agent if the patient requests emergency care or has urgent symptoms.',
          'Hand off to a human agent if the patient explicitly asks to speak with staff.',
          'Hand off to a human agent if the patient expresses dissatisfaction or a complaint.',
        ],
        intent: intelligence.intent,
        conversationState: intelligence.state,
        patientContext: {
          name: intelligence.appointment?.patientName ?? null,
          phone: intelligence.appointment?.phone ?? null,
          email: intelligence.appointment?.email ?? null,
          requestedService: intelligence.appointment?.requestedService ?? null,
          preferredDate: intelligence.appointment?.preferredDate ?? null,
          preferredTime: intelligence.appointment?.preferredTime ?? null,
        },
      };
      const prompt = await withTiming('buildPrompt', clinicId, () =>
        buildPrompt(settingsData || null, text, history, emptyContextForPrompt, emptyCitations, promptOptionsWithoutContext)
      );

      const activityProviderId = getActivityProviderRoute(clinicProfile?.activityType).primaryProviderId;
      const provider = getRegisteredProvider(activityProviderId);
      const start = Date.now();
      const result = await withTiming('generateChatReply', clinicId, () =>
        generateChatReply(prompt, clinicProfile?.activityType, onToken, clinicId)
      );
      const took = Date.now() - start;
      const usedProviderId = result.providerId ?? provider?.id;

      const { data: assistantMsg, error: assistantMsgError } = await withTiming('messages.insert_assistant', clinicId, () =>
        supabaseAdmin.from('messages').insert([
        {
          conversation_id: conversationId,
          clinic_id: clinicId,
          role: 'assistant',
          content: result.text,
          prompt_tokens: result.promptTokens,
          completion_tokens: result.completionTokens,
          model: result.model || null,
          response_time_ms: took,
          metadata: {
            provider: usedProviderId,
            intelligence,
            citations: [],
            context_tokens: 0,
            context_truncated: false,
            has_sufficient_context: false,
            reason: 'general_conversation',
          },
        },
        ]).select('*').single()
      );
      if (assistantMsgError) throw assistantMsgError;

      if (result.totalTokens && result.totalTokens > 0) {
        const estimatedCost = calculateCost(result.model, result.promptTokens ?? 0, result.completionTokens ?? 0);
        await withTiming('ai_usage.insert', clinicId, () => supabaseAdmin.from('ai_usage').insert([
          { clinic_id: clinicId, model: result.model || null, prompt_tokens: result.promptTokens, completion_tokens: result.completionTokens, total_tokens: result.totalTokens, estimated_cost: estimatedCost },
        ]));
      }

      logEvent('ai_request_completed_general', { clinic_id: clinicId, conversation_id: conversationId, provider: usedProviderId, took_ms: took, tokens: result.totalTokens, intent: intelligence.intent });
      return { userMessage: userMsg, assistantMessage: assistantMsg, citations: [] };
    }

    // --- Prompt Construction ---
    // Pass full PromptOptions: clinic info, safety rules, handoff conditions,
    // intent, conversation state, and patient context from intelligence.
    const promptOptions = {
      confidenceThreshold: configuredConfidenceThreshold,
      operatingData,
      activityType: clinicProfile?.activityType ?? null,
      workingHours,
      receptionistState: promptReceptionState,
      clinicInfo,
      safetyRules: [
        'Never provide a medical diagnosis.',
        'Never prescribe medication or recommend specific dosages.',
        'For any urgent or emergency concern, advise the patient to seek immediate professional care.',
        'Do not guess or fabricate information not present in the provided context.',
      ],
      answerBoundaries: [
        'Only answer using the provided context.',
        'If the context does not contain the answer, state that you do not have that information.',
        'Do not invent services, prices, or policies that are not in the context.',
      ],
      handoffConditions: [
        'Hand off to a human agent if the patient requests emergency care.',
        'Hand off to a human agent if the patient explicitly asks to speak with staff.',
        'Hand off to a human agent if the patient expresses dissatisfaction or a complaint.',
        'Hand off to a human agent if you are unsure how to answer accurately.',
      ],
      intent: intelligence.intent,
      conversationState: intelligence.state,
      patientContext: {
        name: intelligence.appointment?.patientName,
        phone: intelligence.appointment?.phone,
        email: intelligence.appointment?.email,
        requestedService: intelligence.appointment?.requestedService,
        preferredDate: intelligence.appointment?.preferredDate,
        preferredTime: intelligence.appointment?.preferredTime,
      },
    };

    // Compact operational turns use only structured clinic facts and booking
    // state. Medical and detailed clinic questions retain the full RAG prompt.
    const prompt = await withTiming('buildPrompt', clinicId, () => skipRagForFastPath
      ? buildFastClinicPrompt(settingsData || null, text, history, promptOptions)
      : citations.length > 0
        ? buildPrompt(settingsData || null, text, history, contextForPrompt, citations, promptOptions)
        : buildPrompt(settingsData || null, text, history, contextForPrompt, undefined, promptOptions));

    const activityProviderId = getActivityProviderRoute(clinicProfile?.activityType).primaryProviderId;
    const provider = getRegisteredProvider(activityProviderId);

    const start = Date.now();
    const result = await withTiming('generateChatReply', clinicId, () =>
      generateChatReply(prompt, clinicProfile?.activityType, onToken, clinicId)
    );
    const took = Date.now() - start;
    const usedProviderId = result.providerId ?? provider?.id;

    // Detect response language for multilingual support
    const responseLanguage = detectLanguage(result.text);

    // Persist assistant message with citations
    // Build assistant metadata and include structured actions for booking flows
    const assistantMetadata: any = {
      provider: usedProviderId,
      raw: result.raw,
      intelligence,
      citations,
      context_tokens: contextTokens,
      context_truncated: contextTruncated,
      has_sufficient_context: hasSufficientContext,
      response_language: responseLanguage,
      // STEP 4 — which authoritative sources were actually available for this
      // reply. Analytics/debugging only; never changes the reply text.
      source_tags: [
        ...(clinicProfile?.hasProfile ? ['clinic_facts'] : []),
        ...(operatingData.usable ? ['operating_data'] : []),
        ...(citations.length > 0 ? ['rag'] : []),
        ...(hasSufficientContext ? [] : ['general_knowledge_only']),
        ...(currentState?.booking?.slot ? ['real_availability'] : []),
      ],
    };

    // Emit structured actions for client-side automation when intent is booking/reschedule/cancel
    const intent = (intelligence && (intelligence.intent || '')).toString().toLowerCase();
    if (intent.includes('book') || intent.includes('booking') || intent.includes('appointment')) {
      assistantMetadata.actions = [
        {
          type: 'suggest_booking',
          suggested_service: intelligence.appointment?.requestedService ?? null,
          suggested_date: intelligence.appointment?.preferredDate ?? null,
          suggested_time: intelligence.appointment?.preferredTime ?? null,
        },
      ];
    } else if (intent.includes('resched') || intent.includes('reschedule')) {
      assistantMetadata.actions = [
        {
          type: 'suggest_reschedule',
          appointment_id: null,
        },
      ];
    } else if (intent.includes('cancel') || intent.includes('cancell')) {
      assistantMetadata.actions = [
        {
          type: 'suggest_cancel',
          appointment_id: null,
        },
      ];
    }

    const { data: assistantMsg, error: assistantMsgError } = await withTiming('messages.insert_assistant', clinicId, () =>
      supabaseAdmin.from('messages').insert([
      {
        conversation_id: conversationId,
        clinic_id: clinicId,
        role: 'assistant',
        content: result.text,
        prompt_tokens: result.promptTokens,
        completion_tokens: result.completionTokens,
        model: result.model || null,
        response_time_ms: took,
        metadata: assistantMetadata,
      },
      ]).select('*').single()
    );
    if (assistantMsgError) throw assistantMsgError;

    // Track usage
    if (result.totalTokens && result.totalTokens > 0) {
      const estimatedCost = calculateCost(result.model, result.promptTokens ?? 0, result.completionTokens ?? 0);
      await withTiming('ai_usage.insert', clinicId, () => supabaseAdmin.from('ai_usage').insert([
        {
          clinic_id: clinicId,
          model: result.model || null,
          prompt_tokens: result.promptTokens,
          completion_tokens: result.completionTokens,
          total_tokens: result.totalTokens,
          estimated_cost: estimatedCost,
        },
      ]));
    }

    await withTiming('ai_events.insert_response', clinicId, () => supabaseAdmin.from('ai_events').insert([
      { clinic_id: clinicId, conversation_id: conversationId, event_type: 'conversation_response', payload: { tokens: result.totalTokens ?? ((result.promptTokens ?? 0) + (result.completionTokens ?? 0)), took, intent: intelligence.intent, citations_count: citations.length, max_confidence: maxConfidence } },
    ]));

    logEvent('ai_request_completed', { clinic_id: clinicId, conversation_id: conversationId, session_id: sessionId, user_id: userId, provider: usedProviderId, took_ms: took, tokens: result.totalTokens, citations: citations.length });

    return { userMessage: userMsg, assistantMessage: assistantMsg, citations };
  } catch (error) {
    logEvent('ai_request_failed', {
      clinic_id: clinicId,
      conversation_id: conversationId,
      session_id: sessionId,
      user_id: userId,
      error: error instanceof Error ? { name: error.name, message: error.message } : String(error),
    }, 'error');

    if (onToken && error instanceof IncompleteAIStreamError) throw error;

    // Graceful degradation (DR: AI provider outage): the patient's message is
    // already persisted. Persist a safe fallback assistant reply and mark the
    // conversation for human follow-up so no conversation is left one-sided
    // and the clinic knows staff attention may be required.
    try {
      const fallbackText =
        'عذراً، حدثت مشكلة مؤقتة في النظام ولا أستطيع الرد الآن. تم تسجيل رسالتك وسيقوم فريق العيادة بمتابعتك في أقرب وقت.';
      const { data: fallbackMsg } = await withTiming('messages.insert_failure_fallback', clinicId, () =>
        supabaseAdmin
          .from('messages')
          .insert([
          {
            conversation_id: conversationId,
            clinic_id: clinicId,
            role: 'assistant',
            content: fallbackText,
            metadata: { fallback: true, handoff_recommended: true },
          },
          ])
          .select('*').single()
      );
      await withTiming('conversations.update_failure_fallback', clinicId, () =>
        supabaseAdmin
          .from('conversations')
          .update({ state: 'awaiting_staff' })
          .eq('id', conversationId)
          .eq('clinic_id', clinicId)
      );
      logEvent('ai_fallback_persisted', { clinic_id: clinicId, conversation_id: conversationId });
      return { userMessage: null as any, assistantMessage: fallbackMsg ?? null, citations: [] };
    } catch (fallbackError) {
      logEvent('ai_fallback_failed', { clinic_id: clinicId, conversation_id: conversationId, error: fallbackError instanceof Error ? fallbackError.message : String(fallbackError) }, 'error');
    }
    throw error;
  }
}
