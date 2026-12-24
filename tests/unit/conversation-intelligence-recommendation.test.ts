import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  classifyIntent: vi.fn(),
  detectConversationIntelligence: vi.fn(),
  getPatientContextFromMetadata: vi.fn(),
  mergePatientContext: vi.fn(),
  createInitialState: vi.fn(),
  getConversationStateFromMetadata: vi.fn(),
  transitionConversationState: vi.fn(),
  mapToLegacyConversationState: vi.fn(),
  reasonServiceProvider: vi.fn(),
}));

vi.mock('@/lib/ai/intentClassifier', () => ({
  SEMANTIC_INTENTS: { GREETING: 'greeting', GENERAL_QUESTION: 'general_question', DENTAL_GENERAL_QUESTION: 'dental_general_question', PATIENT_COMPLAINT: 'patient_complaint', CLINIC_INFORMATION: 'clinic_information', SERVICE_INFORMATION: 'service_information', PROVIDER_INFORMATION: 'provider_information', APPOINTMENT_BOOKING: 'appointment_booking', APPOINTMENT_CANCELLATION: 'appointment_cancellation', APPOINTMENT_RESCHEDULE: 'appointment_reschedule', HUMAN_HANDOFF: 'human_handoff', URGENT_SIGNAL: 'urgent_signal', GOODBYE: 'goodbye', UNKNOWN: 'unknown' },
  classifyIntent: mocks.classifyIntent,
}));
vi.mock('@/lib/ai/intelligence', () => ({ detectConversationIntelligence: mocks.detectConversationIntelligence }));
vi.mock('@/lib/services/patientContext', () => ({
  EMPTY_PATIENT_CONTEXT: { problem: '', requested_need: '', likely_specialty: '', recommended_service: '', recommended_provider: '' },
  getPatientContextFromMetadata: mocks.getPatientContextFromMetadata,
  mergePatientContext: mocks.mergePatientContext,
}));
vi.mock('@/lib/services/conversationStateMachine', () => ({
  createInitialState: mocks.createInitialState,
  getConversationStateFromMetadata: mocks.getConversationStateFromMetadata,
  transitionConversationState: mocks.transitionConversationState,
  mapToLegacyConversationState: mocks.mapToLegacyConversationState,
}));
vi.mock('@/lib/services/receptionistReasoning', () => ({ reasonServiceProvider: mocks.reasonServiceProvider }));
vi.mock('@/lib/server/logging', () => ({ logEvent: vi.fn() }));

import { analyzeAndPersistMessage } from '@/lib/services/conversationIntelligence';

const clinicId = '11111111-1111-1111-1111-111111111111';
const conversationId = '22222222-2222-2222-2222-222222222222';

function createConversationClient(existingMetadata: Record<string, unknown> = {}) {
  const lookup: Record<string, ReturnType<typeof vi.fn>> = {};
  lookup.eq = vi.fn(() => lookup);
  lookup.maybeSingle = vi.fn(async () => ({ data: { metadata: existingMetadata }, error: null }));
  let updateFilters = 0;
  const updateResult = {} as Record<string, ReturnType<typeof vi.fn>>;
  updateResult.eq = vi.fn(() => {
    updateFilters += 1;
    return updateFilters === 2 ? Promise.resolve({ error: null }) : updateResult;
  });
  const update = vi.fn((_payload: Record<string, unknown>) => updateResult);
  const select = vi.fn(() => lookup);
  return {
    client: {
      from: vi.fn(() => ({
        select,
        update,
      })),
    },
    select,
    update,
  };
}

function state() {
  return {
    state: 'DISCOVERING_PROBLEM',
    context: {},
    pending_question: '',
    ready_for_recommendation: false,
    recommended_service_id: null,
    recommended_provider_id: null,
    patient_confirmed_booking: false,
    booking: {},
  };
}

describe('conversation intelligence recommendation integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.classifyIntent.mockResolvedValue({ intent: 'patient_complaint', confidence: 0.9, entities: { problem: 'ألم في ضرس', trigger: 'البارد' } });
    mocks.detectConversationIntelligence.mockReturnValue({ intent: 'patient_complaint', confidence: 0.9, urgency: 'normal', shouldHandoff: false, appointment: {}, lead: { temperature: 'cold' } });
    mocks.getPatientContextFromMetadata.mockImplementation((metadata) => ({
      problem: '',
      requested_need: '',
      likely_specialty: '',
      recommended_service: '',
      recommended_provider: '',
      ...((metadata as Record<string, any> | undefined)?.subject_analysis ?? {}),
    }));
    mocks.mergePatientContext.mockImplementation((existing, incoming) => ({ ...existing, ...Object.fromEntries(Object.entries(incoming).filter(([, value]) => value !== '')) }));
    mocks.createInitialState.mockImplementation((context) => ({ ...state(), context }));
    mocks.getConversationStateFromMetadata.mockImplementation((metadata, fallback) => ({
      ...fallback,
      ...((metadata as Record<string, any> | undefined) ?? {}),
      context: (metadata as Record<string, any> | undefined)?.context ?? fallback.context,
      booking: (metadata as Record<string, any> | undefined)?.booking ?? fallback.booking,
    }));
    mocks.transitionConversationState.mockImplementation((input) => input.current);
    mocks.mapToLegacyConversationState.mockReturnValue('ai');
  });

  it('passes PatientContext to clinic-scoped reasoning and persists valid recommendation IDs', async () => {
    mocks.reasonServiceProvider.mockResolvedValue({
      recommendedServiceId: 'service-a', recommendedServiceName: 'فحص أسنان',
      recommendedProviderId: 'provider-a', recommendedProviderName: 'د. أ', candidates: [], multipleProviders: false,
    });
    const { client, select, update } = createConversationClient({
      booking: { slot: '2026-10-11T15:00:00.000Z', patient_name: 'نرجس حسن' },
      state: 'INITIAL',
      patient_confirmed_booking: false,
    });

    await analyzeAndPersistMessage(client as any, { clinicId, conversationId, text: 'عندي ألم في ضرس' });

    expect(mocks.reasonServiceProvider).toHaveBeenCalledWith(clinicId, expect.objectContaining({ problem: 'ألم في ضرس' }));
    expect(select).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    const updatePayload = update.mock.calls[0][0];
    expect(updatePayload.metadata).toMatchObject({
      booking: { slot: '2026-10-11T15:00:00.000Z', patient_name: 'نرجس حسن' },
      state: 'RECOMMENDING_PROVIDER',
      patient_confirmed_booking: false,
      conversation_state_machine: 'RECOMMENDING_PROVIDER',
      recommended_service_id: 'service-a',
      recommended_provider_id: 'provider-a',
      context: expect.objectContaining({ recommended_service: 'فحص أسنان', recommended_provider: 'د. أ' }),
    });
  });

  it('does not enter recommendation state when deterministic reasoning finds no valid pair', async () => {
    mocks.reasonServiceProvider.mockResolvedValue({ recommendedServiceId: null, recommendedServiceName: null, recommendedProviderId: null, recommendedProviderName: null, candidates: [], multipleProviders: false });
    const { client, select, update } = createConversationClient();

    await analyzeAndPersistMessage(client as any, { clinicId, conversationId, text: 'عندي ألم في ضرس' });

    expect(select).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0].metadata).toMatchObject({
      state: 'DISCOVERING_PROBLEM',
      recommended_service_id: null,
      recommended_provider_id: null,
    });
  });
});
