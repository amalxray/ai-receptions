import { detectConversationIntelligence, type ConversationIntelligence, type ConversationState, type ConversationIntent } from '@/lib/ai/intelligence';
import { classifyIntent, SEMANTIC_INTENTS, type SemanticIntent } from '@/lib/ai/intentClassifier';
import { logEvent } from '@/lib/server/logging';
import { EMPTY_PATIENT_CONTEXT, getPatientContextFromMetadata, mergePatientContext, type PatientContext } from './patientContext';
import { createInitialState, getConversationStateFromMetadata, transitionConversationState as transitConvoState, mapToLegacyConversationState, type ConversationStateDetail } from './conversationStateMachine';
import { reasonServiceProvider } from './receptionistReasoning';

export type IntelligenceClient = {
  from(table: string): any;
};

export const ANALYTICS_EVENTS = {
  conversationStarted: 'conversation_started',
  leadDetected: 'lead_detected',
  appointmentRequested: 'appointment_requested',
  appointmentBooked: 'appointment_booked',
  humanHandoff: 'human_handoff',
  conversationClosed: 'conversation_closed',
  conversationStateChanged: 'conversation_state_changed',
} as const;

const INFORMATIONAL_SEMANTIC_INTENTS: ReadonlySet<SemanticIntent> = new Set([
  SEMANTIC_INTENTS.CLINIC_INFORMATION,
  SEMANTIC_INTENTS.SERVICE_INFORMATION,
  SEMANTIC_INTENTS.PROVIDER_INFORMATION,
]);
const INFORMATIONAL_CONVERSATION_INTENTS: ReadonlySet<ConversationIntent> = new Set<ConversationIntent>([
  'pricing_inquiry',
  'insurance_inquiry',
  'services_inquiry',
  'clinic_hours',
  'location',
]);

async function withIntelligenceTiming<T>(
  stage: string,
  clinicId: string,
  conversationId: string | null,
  run: () => PromiseLike<T> | T,
): Promise<T> {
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
      conversation_id: conversationId,
      elapsed_ms: Date.now() - startedAt,
      outcome,
    });
  }
}

function withIntelligenceSyncTiming<T>(stage: string, clinicId: string, conversationId: string | null, run: () => T): T {
  const startedAt = Date.now();
  let outcome: 'ok' | 'error' = 'ok';
  try {
    return run();
  } catch (error) {
    outcome = 'error';
    throw error;
  } finally {
    logEvent('[TIMING]', {
      stage,
      clinic_id: clinicId,
      conversation_id: conversationId,
      elapsed_ms: Date.now() - startedAt,
      outcome,
    });
  }
}

export async function recordAnalyticsEvent(client: IntelligenceClient, event: {
  clinicId: string;
  conversationId?: string | null;
  type: string;
  payload?: Record<string, unknown>;
}) {
  const { error } = await withIntelligenceTiming(`analytics.${event.type}`, event.clinicId, event.conversationId ?? null, () =>
    client.from('ai_events').insert([{
      clinic_id: event.clinicId,
      conversation_id: event.conversationId ?? null,
      event_type: event.type,
      payload: event.payload ?? {},
    }])
  );
  if (error) throw error;
}

export async function recordAppointmentBooked(client: IntelligenceClient, params: {
  clinicId: string;
  conversationId: string;
  appointmentId?: string | null;
}) {
  await recordAnalyticsEvent(client, {
    clinicId: params.clinicId,
    conversationId: params.conversationId,
    type: ANALYTICS_EVENTS.appointmentBooked,
    payload: { appointment_id: params.appointmentId ?? null },
  });
}

export async function analyzeAndPersistMessage(client: IntelligenceClient, params: {
  clinicId: string;
  conversationId: string;
  text: string;
  confidenceThreshold?: number;
}): Promise<ConversationIntelligence> {
  // PRIMARY: LLM semantic classification (handles dialects, typos, phrasing).
  // FALLBACK: deterministic keyword rules for explicit actions / emergencies.
  const threshold = params.confidenceThreshold ?? 0.65;
  const [semantic, conversationResult] = await Promise.all([
    withIntelligenceTiming('classifyIntent', params.clinicId, params.conversationId, () => classifyIntent(params.text)),
    withIntelligenceTiming('loadConversationMetadata', params.clinicId, params.conversationId, () =>
      client.from('conversations')
        .select('metadata')
        .eq('id', params.conversationId)
        .eq('clinic_id', params.clinicId)
        .maybeSingle()
    ),
  ]);
  if (conversationResult.error) throw conversationResult.error;
  const existingMetadata =
    conversationResult.data?.metadata &&
    typeof conversationResult.data.metadata === 'object' &&
    !Array.isArray(conversationResult.data.metadata)
      ? conversationResult.data.metadata as Record<string, unknown>
      : {};

  // Map semantic intent list (14 intents) to the legacy ConversationIntent union.
  // The legacy keyword rules fill any gaps with entity extraction (appointment, contact).
  let semanticAsLegacy: ConversationIntent;
  if (semantic.conversationIntent) {
    semanticAsLegacy = semantic.conversationIntent;
  } else {
    switch (semantic.intent as SemanticIntent) {
      case SEMANTIC_INTENTS.GREETING: semanticAsLegacy = 'greeting'; break;
      case SEMANTIC_INTENTS.GENERAL_QUESTION: semanticAsLegacy = 'general_question'; break;
      case SEMANTIC_INTENTS.DENTAL_GENERAL_QUESTION: semanticAsLegacy = 'general_question'; break;
      case SEMANTIC_INTENTS.PATIENT_COMPLAINT: semanticAsLegacy = 'patient_complaint'; break;
      case SEMANTIC_INTENTS.CLINIC_INFORMATION:
      case SEMANTIC_INTENTS.SERVICE_INFORMATION:
      case SEMANTIC_INTENTS.PROVIDER_INFORMATION:
        semanticAsLegacy = 'services_inquiry'; break;
      case SEMANTIC_INTENTS.APPOINTMENT_BOOKING: semanticAsLegacy = 'appointment_booking'; break;
      case SEMANTIC_INTENTS.APPOINTMENT_CANCELLATION: semanticAsLegacy = 'appointment_cancellation'; break;
      case SEMANTIC_INTENTS.APPOINTMENT_RESCHEDULE: semanticAsLegacy = 'appointment_reschedule'; break;
      case SEMANTIC_INTENTS.HUMAN_HANDOFF: semanticAsLegacy = 'human_handoff'; break;
      case SEMANTIC_INTENTS.URGENT_SIGNAL: semanticAsLegacy = 'emergency'; break;
      case SEMANTIC_INTENTS.GOODBYE: semanticAsLegacy = 'goodbye'; break;
      default: semanticAsLegacy = 'unknown'; break;
    }
  }

  // Use the LLM classifier output when it is confident enough.
  // Fall back to the keyword/lexical engine for entity extraction + legacy handling.
  let intelligence: ConversationIntelligence;
  if (semantic && semantic.confidence >= threshold) {
    intelligence = detectConversationIntelligence(params.text, threshold);
    // Override intent + confidence from the semantic classifier.
    intelligence = {
      ...intelligence,
      intent: semanticAsLegacy,
      confidence: semantic.confidence,
      // Keep severity from semantic entities if present
      urgency: semantic.entities?.urgency === 'critical'
        ? 'critical'
        : semantic.entities?.urgency === 'high'
          ? 'high'
          : intelligence.urgency,
      shouldHandoff: semanticAsLegacy === 'human_handoff' || semanticAsLegacy === 'emergency' || (semanticAsLegacy !== 'unknown' && semanticAsLegacy !== 'greeting' && semanticAsLegacy !== 'goodbye' && semanticAsLegacy !== 'general_question' && semanticAsLegacy !== 'patient_complaint' && semantic.confidence < threshold),
      appointment: {
        ...intelligence.appointment,
        requestedService: semantic.entities?.requested_service ?? intelligence.appointment?.requestedService ?? null,
        preferredTime: semantic.entities?.time ?? intelligence.appointment?.preferredTime ?? null,
      },
    };
  } else {
    intelligence = detectConversationIntelligence(params.text, threshold);
  }
  intelligence = { ...intelligence, semanticFastPath: semantic.fastPath === true };

  // --- Conversation engine: patient context + state machine ---
  // Load existing patient context, update it from the current message's entities,
  // then run the deterministic state machine (never jumps to booking prematurely).
  let patientContext: PatientContext = EMPTY_PATIENT_CONTEXT;
  let convoState: ConversationStateDetail;
  try {
    // Use the anon/cli client passed in (it's supabaseAdmin in production).
    const loader = (client as any).from ? client : null;
    // Prefer the provided client for consistency.
    const existingCtx = withIntelligenceSyncTiming('loadPatientContext', params.clinicId, params.conversationId, () =>
      getPatientContextFromMetadata(existingMetadata)
    );
    patientContext = withIntelligenceSyncTiming('savePatientContext.prepare', params.clinicId, params.conversationId, () => mergePatientContext(existingCtx, {
      problem: (semantic.entities?.problem as string) || (intelligence.appointment?.requestedService as string) || existingCtx.problem,
      duration: (semantic.entities?.duration as string) || existingCtx.duration,
      trigger: (semantic.entities?.trigger as string) || existingCtx.trigger,
      urgency: ((semantic.entities?.urgency as PatientContext['urgency']) || existingCtx.urgency || (intelligence.urgency === 'critical' ? 'critical' : intelligence.urgency)),
      requested_need: (semantic.entities?.requested_service as string) || (intelligence.appointment?.requestedService as string) || existingCtx.requested_need,
      likely_specialty: (semantic.entities?.requested_specialty as string) || existingCtx.likely_specialty,
    }));

    const fallback = createInitialState(patientContext);
    convoState = withIntelligenceSyncTiming('loadConversationState', params.clinicId, params.conversationId, () =>
      getConversationStateFromMetadata(existingMetadata, fallback)
    );

    // Resolve concrete clinic resources only after we know what the patient
    // needs. `reasonServiceProvider` always scopes its queries by clinic_id,
    // so a conversation can never receive a Demo/other-clinic recommendation.
    // A recommendation is valid only when both IDs are real clinic resources.
    if (patientContext.problem.trim().length > 1) {
      const recommendation = await withIntelligenceTiming('reasonServiceProvider', params.clinicId, params.conversationId, () =>
        reasonServiceProvider(params.clinicId, patientContext)
      );
      if (recommendation.recommendedServiceId && recommendation.recommendedProviderId) {
        convoState.recommended_service_id = recommendation.recommendedServiceId;
        convoState.recommended_provider_id = recommendation.recommendedProviderId;
        patientContext = mergePatientContext(patientContext, {
          recommended_service: recommendation.recommendedServiceName ?? '',
          recommended_provider: recommendation.recommendedProviderName ?? '',
        });
      }
    }

    convoState.context = patientContext;
    convoState = withIntelligenceSyncTiming('persistConversationState.prepare', params.clinicId, params.conversationId, () => transitConvoState({
      intent: semantic.intent,
      patientText: params.text,
      current: convoState,
      hasUrgentSignal: semantic.intent === SEMANTIC_INTENTS.URGENT_SIGNAL || intelligence.urgency === 'critical',
      patientRequestsHuman: semantic.intent === SEMANTIC_INTENTS.HUMAN_HANDOFF,
    }));
    convoState.context = patientContext;

    // The detailed recommendation state is entered only after deterministic
    // service/provider matching succeeds. A booking request still follows the
    // state machine's confirmation guard above.
    if (
      convoState.recommended_service_id &&
      convoState.recommended_provider_id &&
      semantic.intent !== SEMANTIC_INTENTS.APPOINTMENT_BOOKING &&
      !convoState.patient_confirmed_booking &&
      convoState.state !== 'BOOKING' &&
      convoState.state !== 'AWAITING_BOOKING_CONFIRMATION'
    ) {
      convoState.state = 'RECOMMENDING_PROVIDER';
      convoState.ready_for_recommendation = true;
    }
  } catch (ctxErr) {
    // Don't let context/state failures break the core AI response.
    convoState = createInitialState(patientContext);
    convoState.context = patientContext;
  }

  const metadata = {
    intelligence: {
      intent: intelligence.intent,
      confidence: intelligence.confidence,
      urgency: intelligence.urgency,
      appointment: intelligence.appointment,
      updated_at: new Date().toISOString(),
      semantic: { intent: semantic.intent, confidence: semantic.confidence, entities: semantic.entities },
    },
    conversation_state_machine: convoState.state,
    subject_analysis: patientContext,
  };

  const existingReceptionContext =
    existingMetadata.reception_context &&
    typeof existingMetadata.reception_context === 'object' &&
    !Array.isArray(existingMetadata.reception_context)
      ? existingMetadata.reception_context as Record<string, unknown>
      : {};
  const existingBooking =
    existingMetadata.booking &&
    typeof existingMetadata.booking === 'object' &&
    !Array.isArray(existingMetadata.booking)
      ? existingMetadata.booking as Record<string, unknown>
      : {};
  const isInformationalTurn =
    INFORMATIONAL_SEMANTIC_INTENTS.has(semantic.intent) ||
    INFORMATIONAL_CONVERSATION_INTENTS.has(intelligence.intent);
  const bookingAlreadyCompleted = Boolean(existingBooking.appointment_id) || existingMetadata.state === 'COMPLETED';
  const nextMetadata: Record<string, unknown> = {
    ...existingMetadata,
    ...metadata,
    ...convoState,
    updated_at: new Date().toISOString(),
  };
  if (isInformationalTurn || bookingAlreadyCompleted) {
    nextMetadata.reception_context = {
      ...existingReceptionContext,
      booking_intent: false,
    };
  }

  const { error: conversationError } = await withIntelligenceTiming(
    'update_conversations.persist_context_and_state',
    params.clinicId,
    params.conversationId,
    () => client.from('conversations')
      .update({
        conversation_state: mapToLegacyConversationState(convoState.state),
        intent: intelligence.intent,
        intent_confidence: intelligence.confidence,
        urgency: intelligence.urgency,
        appointment_data: intelligence.appointment,
        metadata: nextMetadata,
      })
      .eq('id', params.conversationId)
      .eq('clinic_id', params.clinicId)
  );
  if (conversationError) throw conversationError;

  if (intelligence.lead.temperature !== 'cold') {
    const { error } = await withIntelligenceTiming('ai_leads.insert', params.clinicId, params.conversationId, () =>
      client.from('ai_leads').insert([{
        clinic_id: params.clinicId,
        conversation_id: params.conversationId,
        patient_contact: intelligence.appointment,
        score: intelligence.lead.confidence,
        lead_temperature: intelligence.lead.temperature,
        intent: intelligence.intent,
        urgency: intelligence.urgency,
        estimated_value: intelligence.lead.estimatedValue,
        confidence: intelligence.lead.confidence,
        metadata: { source: 'conversation_intelligence' },
      }])
    );
    if (error) throw error;
    await recordAnalyticsEvent(client, { clinicId: params.clinicId, conversationId: params.conversationId, type: ANALYTICS_EVENTS.leadDetected, payload: intelligence.lead });
  }

  if (intelligence.intent === 'appointment_booking' || intelligence.intent === 'appointment_reschedule') {
    await recordAnalyticsEvent(client, { clinicId: params.clinicId, conversationId: params.conversationId, type: ANALYTICS_EVENTS.appointmentRequested, payload: intelligence.appointment });
  }
  if (intelligence.shouldHandoff) {
    await recordAnalyticsEvent(client, { clinicId: params.clinicId, conversationId: params.conversationId, type: ANALYTICS_EVENTS.humanHandoff, payload: { reason: intelligence.intent, confidence: intelligence.confidence } });
  }

  return intelligence;
}

export async function transitionConversationState(client: IntelligenceClient, params: {
  clinicId: string;
  conversationId: string;
  state: ConversationState;
  staffId?: string | null;
}) {
  const values: Record<string, unknown> = { conversation_state: params.state };
  if (params.state === 'assigned_staff') values.assigned_staff_id = params.staffId ?? null;
  if (params.state === 'closed' || params.state === 'resolved') values.ended_at = new Date().toISOString();
  const { data, error } = await client.from('conversations').update(values)
    .eq('id', params.conversationId).eq('clinic_id', params.clinicId).select('*').single();
  if (error) throw error;
  if (params.state === 'closed') {
    await recordAnalyticsEvent(client, { clinicId: params.clinicId, conversationId: params.conversationId, type: ANALYTICS_EVENTS.conversationClosed });
  }
  return data;
}
