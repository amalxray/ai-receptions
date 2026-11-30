import { describe, it, expect } from 'vitest';
import { buildFastClinicPrompt, buildPrompt, buildWorkingHoursSection } from '../../lib/ai/promptManager';
import { ClinicAISettings } from '../../types/db';

describe('Prompt Manager', () => {
  const mockSettings: ClinicAISettings = {
    id: 'settings-1',
    clinic_id: 'clinic-1',
    assistant_name: 'ClinicBot',
    tone: 'very formal',
    language: 'formal English',
    created_at: '',
    updated_at: '',
  };

  const mockHistory = [
    { role: 'patient' as const, content: 'Do you accept Cigna?' },
    { role: 'assistant' as const, content: 'Yes, we do accept Cigna PPO.' },
  ];

  const mockContext = [
    { id: 'chunk-1', document_id: 'doc-1', chunk_index: 0, content: 'We are in-network with Cigna PPO.', similarity: 0.9, type: 'unstructured' as const, document: { id: 'doc-1', original_filename: 'faq.txt', file_type: 'text', mime_type: 'text/plain' } },
  ];

  it('groups Saturday through Thursday and gives the emergency phone for a closed Friday', () => {
    const summary = buildWorkingHoursSection({
      days: [0, 1, 2, 3, 4, 6].map((weekday) => ({
        weekday,
        start_time: '09:00:00',
        end_time: '20:00:00',
      })),
      todayName: 'Saturday',
      todayWeekday: 6,
      currentTime: '12:00',
      isOpenNow: true,
    });

    expect(summary).toContain('السبت إلى الخميس: 09:00 – 20:00');
    expect(summary).toContain('الجمعة: مغلق (للحالات الطارئة فقط، الاتصال المسبق على 0569509093)');
    expect(summary).not.toContain('السبت: 09:00');
  });

  it('builds a compact operational prompt from structured clinic facts only', () => {
    const prompt = buildFastClinicPrompt(mockSettings, 'What are your hours?', [], {
      intent: 'clinic_hours',
      clinicInfo: { name: 'Dentaire Clinic', address: 'Main Street', phone: '0501234567' },
      operatingData: {
        services: [{
          id: 'cleaning', name: 'Cleaning', description: 'Routine cleaning', duration_minutes: 30,
          pricing_type: 'fixed', price: 100, price_min: null, price_max: null,
          price_visible_to_patients: true, active: true,
        }],
        providers: [], providerServiceIds: [], currency: 'ils', hasServices: true, hasProviders: false, usable: true,
      },
      workingHours: {
        days: [{ weekday: 0, start_time: '09:00:00', end_time: '17:00:00' }],
        todayName: 'Sunday', todayWeekday: 0, currentTime: '12:00', isOpenNow: true,
      },
    });

    expect(prompt).toContain('Dentaire Clinic');
    expect(prompt).toContain('Cleaning');
    expect(prompt).toContain('100');
    expect(prompt).toContain('09:00');
    expect(prompt).not.toContain('General Dental Knowledge');
    expect(prompt).not.toContain('Context:');
  });

  it('should build a full RAG prompt with history, settings, and context', () => {
    const question = 'Great, what about Aetna?';
    const prompt = buildPrompt(mockSettings, question, mockHistory, mockContext);

    // Check for all components
    expect(prompt).toContain('Your name is ClinicBot');
    expect(prompt).toContain('Your tone should be very formal');
    expect(prompt).toContain('You must respond in formal English');
    expect(prompt).toContain('User: Do you accept Cigna?');
    expect(prompt).toContain('Assistant: Yes, we do accept Cigna PPO.');
    expect(prompt).toContain('Context:\n---\n[Source: faq.txt, ID: doc-1, Chunk: 0]\nWe are in-network with Cigna PPO.');
    expect(prompt).toContain('Question: Great, what about Aetna?');
  });

  it('includes the mandatory CBCT range price in full and fallback system prompts', () => {
    const expected = 'السعر يبدأ من 70 شيكل ويصل إلى 300 شيكل حسب ما يطلبه الطبيب (سن، جزء، فك، فكين).';
    expect(buildPrompt(mockSettings, 'كم سعر CBCT؟', [], mockContext)).toContain(expected);
    expect(buildPrompt(mockSettings, 'كم سعر CBCT؟', [], [])).toContain(expected);
  });

  it('enforces Arabic-only purity in the RAG prompt (no language mixing / auto-translation)', () => {
    const question = 'أريد حجز تصوير بانوراما';
    const prompt = buildPrompt(mockSettings, question, mockHistory, mockContext);

    // The strict language-purity directive must be present in the prompt…
    expect(prompt).toContain('LANGUAGE PURITY (mandatory)');
    expect(prompt).toContain('NEVER mix languages in one reply');
    expect(prompt).toContain('NEVER auto-translate');
    // …and it must still coexist with the existing language instruction.
    expect(prompt).toContain('You must respond in');
  });

  it('enforces Arabic-only purity in the fallback prompt too', () => {
    const question = 'أريد حجز تصوير بانوراما';
    const prompt = buildPrompt(mockSettings, question, [], []); // no context → fallback path

    expect(prompt).toContain('LANGUAGE PURITY (mandatory)');
    expect(prompt).toContain('NEVER mix languages in one reply');
    expect(prompt).toContain('NEVER auto-translate');
  });

  it('should build a fallback prompt when no context is provided', () => {
    const question = 'What are your hours?';
    const prompt = buildPrompt(mockSettings, question, [], []); // No history, no context

    expect(prompt).not.toContain('Context:');
    expect(prompt).toContain('a dental clinic named ClinicBot');
    // The fallback still instructs the AI to answer naturally while including
    // the general dental knowledge section (Layer 1) and clinic-fact honesty.
    expect(prompt).toContain('General Dental Knowledge');
    expect(prompt).toContain('final assessment must be by a dentist after an examination');
    expect(prompt).toContain('Question: What are your hours?');
  });

  it('should use default settings if none are provided', () => {
    const question = 'Hi';
    const prompt = buildPrompt(null, question, [], []);

    expect(prompt).toContain('a dental clinic named AI Assistant');
    expect(prompt).toContain('Your tone should be professional and friendly');
    expect(prompt).toContain('You must respond in the user\'s language');
  });

  it('should include clinic info, safety rules, and handoff conditions when provided', () => {
    const question = 'Do you accept insurance?';
    const prompt = buildPrompt(mockSettings, question, [], mockContext, undefined, {
      clinicInfo: {
        name: 'Smile Dental Clinic',
        address: '123 Main St',
        phone: '+15551234567',
        website: 'https://smiledental.example.com',
      },
      safetyRules: [
        'Never provide a medical diagnosis.',
        'Never prescribe medication.',
      ],
      answerBoundaries: [
        'Only answer using the provided context.',
      ],
      handoffConditions: [
        'Hand off to a human agent if the patient requests emergency care.',
      ],
      intent: 'insurance_inquiry',
      conversationState: 'ai',
      confidenceThreshold: 0.7,
    });

    expect(prompt).toContain('Clinic Information:');
    expect(prompt).toContain('Name: Smile Dental Clinic');
    expect(prompt).toContain('Address: 123 Main St');
    expect(prompt).toContain('Phone: +15551234567');
    expect(prompt).toContain('Website: https://smiledental.example.com');
    expect(prompt).toContain('Medical Safety Rules:');
    expect(prompt).toContain('Never provide a medical diagnosis.');
    expect(prompt).toContain('Never prescribe medication.');
    expect(prompt).toContain('Answer Boundaries:');
    expect(prompt).toContain('Only answer using the provided context.');
    expect(prompt).toContain('Human Handoff Rules:');
    expect(prompt).toContain('Hand off to a human agent if the patient requests emergency care.');
    expect(prompt).toContain('Conversation Intent: insurance_inquiry');
    expect(prompt).toContain('Conversation State: ai');
    expect(prompt).toContain('Source Citation Instructions:');
  });

  it('should include citations with document and chunk metadata', () => {
    const question = 'What is your pricing?';
    const citations = [{
      documentId: 'doc-1',
      filename: 'pricing.txt',
      chunkId: 'chunk-1',
      chunkIndex: 2,
      pageNumber: 3,
      confidenceScore: 0.92,
      content: 'Cleaning costs $100.',
    }];
    const prompt = buildPrompt(mockSettings, question, [], mockContext, citations, {
      confidenceThreshold: 0.7,
    });

    expect(prompt).toContain('[Source: pricing.txt, ID: doc-1, Chunk: 2]');
    expect(prompt).toContain('[Document ID: doc-1, Chunk ID: chunk-1, Page: 3]');
    expect(prompt).toContain('Confidence: 0.92');
    expect(prompt).toContain('We are in-network with Cigna PPO.');
  });

  it('should include patient context when provided', () => {
    const question = 'I need a root canal';
    const prompt = buildPrompt(mockSettings, question, [], mockContext, undefined, {
      patientContext: {
        name: 'Ahmed',
        requestedService: 'Root canal',
        preferredDate: '2026-08-20',
        preferredTime: '10:00',
      },
    });

    expect(prompt).toContain('Patient Context:');
    expect(prompt).toContain('Name: Ahmed');
    expect(prompt).toContain('Requested service: Root canal');
    expect(prompt).toContain('Preferred date: 2026-08-20');
    expect(prompt).toContain('Preferred time: 10:00');
  });

  it('should omit patient context section when no patient data is provided', () => {
    const question = 'What are your hours?';
    const prompt = buildPrompt(mockSettings, question, [], mockContext, undefined, {
      patientContext: {},
    });

    expect(prompt).not.toContain('Patient Context:');
  });
});

describe('Prompt Manager — receptionist grounding (no-hallucination behavior)', () => {
  const settings: ClinicAISettings = { id: 's1', clinic_id: 'c1', assistant_name: 'Bot', tone: 'friendly', language: 'ar', created_at: '', updated_at: '' };

  it('injects the real clinic profile and forbids location inference / invented facts', () => {
    const prompt = buildPrompt(settings, 'وين العيادة؟', [], [], undefined, {
      clinicInfo: { name: 'Demo Dental Clinic', address: 'Demo Street 12, Amman, Jordan', phone: '+970-' },
    });
    expect(prompt).toContain('Name: Demo Dental Clinic');
    expect(prompt).toContain('Address: Demo Street 12, Amman, Jordan');
    expect(prompt).toContain('NEVER infer the clinic location from the patient');
    expect(prompt).toContain('NEVER invent a clinic name/address');
  });

  it('never invents descriptors/adjectives beyond the clinic data', () => {
    const prompt = buildPrompt(settings, 'بدي اعمل زراعة', [], [], undefined, {
      clinicInfo: { name: 'Demo' },
      receptionistState: {
        state: 'RECOMMENDING_PROVIDER',
        recommended_service_id: null,
        recommended_provider_id: null,
        patient_confirmed_booking: false,
        pending_question: '',
        booking: { service_id: null, provider_id: null, slot: null, patient_name: null, phone: null, email: null },
      },
    });
    expect(prompt).toContain('STRICT GROUNDING');
    expect(prompt).toMatch(/متميز/); // the guard explicitly forbids this word
    expect(prompt).toContain('NEVER add descriptive words like');
  });

  it('does not repeat the proposed slot while patient booking details are incomplete', () => {
    const prompt = buildPrompt(settings, 'أي ساعة متوفر؟', [], [], undefined, {
      receptionistState: {
        state: 'AWAITING_BOOKING_CONFIRMATION',
        recommended_service_id: 'svc',
        recommended_provider_id: 'p1',
        patient_confirmed_booking: false,
        pending_question: '',
        booking: { service_id: 'svc', provider_id: 'p1', slot: '2026-09-04T13:30:00.000Z', patient_name: null, phone: null, email: null },
      },
    });
    expect(prompt).not.toContain('REAL proposed slot');
    expect(prompt).not.toContain('2026-09-04T13:30:00.000Z');
    expect(prompt).toContain('Only the explicit Confirm button creates it');
    expect(prompt).toContain('claim that the booking or Calendar event was saved');
  });

  it('instructs the receptionist to remember names, state evening times accurately, answer prices, and clarify unclear text', () => {
    const prompt = buildPrompt(settings, 'على الاكيز', [], [], undefined, {
      receptionistState: {
        state: 'BOOKING',
        recommended_service_id: 'svc',
        recommended_provider_id: 'p1',
        patient_confirmed_booking: false,
        pending_question: '',
        booking: { service_id: 'svc', provider_id: 'p1', slot: '2026-09-04T19:30:00', patient_name: null, phone: null, email: null },
      },
    });

    expect(prompt).toContain('NAME MEMORY');
    expect(prompt).toContain('19:30 = 7:30 مساءً');
    expect(prompt).toContain('CLARIFICATION');
    expect(prompt).toContain('PRICE QUESTIONS');
  });
});

describe('Prompt Manager — STEP 4 source separation & anti-hallucination', () => {
  const settings: ClinicAISettings = { id: 's1', clinic_id: 'c1', assistant_name: 'Bot', tone: 'friendly', language: 'ar', created_at: '', updated_at: '' };
  const ctx = [
    { id: 'chunk-1', document_id: 'doc-1', chunk_index: 0, content: 'قائمة الأسعار', similarity: 0.9, type: 'unstructured' as const, document: { id: 'doc-1', original_filename: 'pricing.txt', file_type: 'text', mime_type: 'text/plain' } },
  ];
  const citations = [{
    documentId: 'doc-1', filename: 'pricing.txt', chunkId: 'chunk-1', chunkIndex: 0, pageNumber: null, confidenceScore: 0.4, content: 'قائمة الأسعار',
  }];

describe('Prompt Manager — STEP 5 Network Discovery Mode', () => {
  const settings5: ClinicAISettings = {
    id: 'settings-5',
    clinic_id: 'clinic-1',
    assistant_name: 'مساعد العيادة',
    tone: 'friendly',
    language: 'Arabic',
    created_at: '',
    updated_at: '',
  };

  const baseReceptionState = {
    state: 'RECOMMENDING_PROVIDER' as const,
    recommended_service_id: null,
    recommended_provider_id: null,
    patient_confirmed_booking: false,
    pending_question: '',
    booking: { service_id: null, provider_id: null, slot: null, patient_name: null, phone: null, email: null },
  };

  it('renders the per-turn discovery note ONLY when present (Clinic Reception Mode is the default)', () => {
    const withGuidance = buildPrompt(settings5, 'وين عيادة ثانية؟', [], [], undefined, {
      receptionistState: {
        ...baseReceptionState,
        discovery_guidance: 'Network Discovery Mode (this turn only): REAL directory matches: عيادة النور (نابلس) — 12.3 km.',
      },
    });
    expect(withGuidance).toContain('Network Discovery Mode (this turn only)');
    expect(withGuidance).toContain('عيادة النور');
    expect(withGuidance).toContain('This clinic remains the default');

    const withoutGuidance = buildPrompt(settings5, 'مرحبا', [], [], undefined, {
      receptionistState: { ...baseReceptionState },
    });
    expect(withoutGuidance).not.toContain('Network Discovery Mode');
  });

  it('adds imaging-specific warm tone, exact-date calendar checks, and sequential booking rules', () => {
    const prompt = buildPrompt(settings5, 'أريد موعد بانوراما الأربعاء', [], [], undefined, {
      activityType: 'imaging_center',
      receptionistState: {
        ...baseReceptionState,
        state: 'BOOKING',
        recommended_service_id: 'panorama',
      },
    });

    expect(prompt).toContain('سلامتك');
    expect(prompt).toContain('real availability for that exact date');
    expect(prompt).toContain('patient name, then a contact phone number');
    expect(prompt).toContain('direct the patient to the booking confirmation card');
    expect(prompt).toContain('Do not ask for textual confirmation');
    expect(prompt).toContain('do not repeat greetings or already answered questions');
    expect(prompt).not.toContain('phone is OPTIONAL');
    expect(prompt).not.toContain('General Dental Knowledge');
    expect(prompt).not.toContain('بعد فحص الطبيب');

    const newConversationPrompt = buildPrompt(settings5, 'مرحبا', [], [], undefined, {
      activityType: 'imaging_center',
    });
    expect(newConversationPrompt).toContain('Business Activity: IMAGING CENTER');
    expect(newConversationPrompt).toContain('سلامتك');
    expect(newConversationPrompt).not.toContain('dental clinic named');
  });

  it('applies the unified sequential phone-required booking flow to ordinary clinics', () => {
    const prompt = buildPrompt(settings5, 'أريد أحجز موعد', [], [], undefined, {
      activityType: 'clinic',
      receptionistState: {
        ...baseReceptionState,
        state: 'BOOKING',
        recommended_service_id: 'service-1',
      },
    });

    expect(prompt).toContain('UNIFIED CHAT BOOKING POLICY (all clinics');
    expect(prompt).toContain('check real availability for that exact clinic-local date first');
    expect(prompt).toContain('ask for the patient\'s name; then ask for a valid contact phone');
    expect(prompt).toContain('Only the explicit Confirm button persists a booking');
    expect(prompt).not.toContain('Phone is OPTIONAL');
  });
});

  it('injects the DATA SOURCE SEPARATION directive when context exists', () => {
    const prompt = buildPrompt(settings, 'كم سعر التنظيف؟', [], ctx, citations, { confidenceThreshold: 0.7 });
    expect(prompt).toContain('DATA SOURCE SEPARATION');
    expect(prompt).toContain('ClinicFacts');
    expect(prompt).toContain('OperatingData');
    expect(prompt).toContain('General Dental Knowledge');
    expect(prompt).toContain('patient_location is about the PATIENT');
    expect(prompt).toContain('NEVER calculate availability, timezones, or slots');
  });

  it('injects the no-RAG variant when there is no context', () => {
    const prompt = buildPrompt(settings, 'وين العيادة؟', [], [], undefined, { clinicInfo: { name: 'Demo' } });
    expect(prompt).toContain('DATA SOURCE SEPARATION');
    expect(prompt).toContain('none was retrieved for this turn');
    expect(prompt).toContain('RAG / Clinic Knowledge');
  });

  it('forbids stating low-confidence RAG as a confirmed clinic fact', () => {
    const prompt = buildPrompt(settings, 'كم سعر التنظيف؟', [], ctx, citations, { confidenceThreshold: 0.7 });
    expect(prompt).toContain('Confidence is below the threshold');
    expect(prompt).toContain('must NOT state it as a confirmed clinic fact');
  });

  it('never lets General Dental Knowledge become clinic policy/price/doctor/availability', () => {
    const prompt = buildPrompt(settings, 'بدي زراعة', [], [], undefined, {});
    expect(prompt).toMatch(/General Dental Knowledge: ONLY for educational answers/);
    expect(prompt).toMatch(/final assessment is made by a dentist after an examination/);
  });
});
