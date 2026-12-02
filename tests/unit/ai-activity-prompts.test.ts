import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildActivityPersonaSection,
  buildPrompt,
  ENABLED_ACTIVITIES,
} from '@/lib/ai/promptManager';
import { getApiKeyForActivity } from '@/lib/ai/providers/gemini';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('activity-specific AI prompts', () => {
  it('keeps the existing dental-clinic prompt for clinics', () => {
    const prompt = buildPrompt(null, 'هل تقدمون تنظيف الأسنان؟ لدي ألم', [], [], undefined, {
      activityType: 'clinic',
    });

    expect(prompt).toContain('تنظيف');
    expect(prompt).toContain('ألم');
    expect(prompt).toContain('General Dental Knowledge');
  });

  it('limits imaging-center prompts to imaging and excludes dental cleaning', () => {
    const prompt = buildPrompt(null, 'أريد بانوراما وCT', [], [], undefined, {
      activityType: 'imaging_center',
    });

    expect(prompt).toContain('بانوراما');
    expect(prompt).toContain('CT');
    expect(prompt).not.toContain('تنظيف');
  });

  it('enables the lab prompt without inheriting the dental-clinic prompt', () => {
    expect(ENABLED_ACTIVITIES).toEqual(['clinic', 'imaging_center', 'dental_lab']);
    expect(buildActivityPersonaSection('dental_lab')).toContain('تركيبات الأسنان');

    const runtimePrompt = buildPrompt(null, 'استفسار', [], [], undefined, {
      activityType: 'dental_lab',
    });
    expect(runtimePrompt).toContain('DENTAL-LAB SCOPE');
    expect(runtimePrompt).toContain('تركيبات الأسنان');
    expect(runtimePrompt).not.toContain('General Dental Knowledge');
  });
});

describe('activity-specific Gemini API keys', () => {
  it('uses the dedicated key for each activity, even for the disabled lab', () => {
    vi.stubEnv('GEMINI_API_KEY_DENTAL', 'test-dental-key');
    vi.stubEnv('GEMINI_API_KEY_IMAGING', 'test-imaging-key');
    vi.stubEnv('GEMINI_API_KEY_LAB', 'test-lab-key');

    expect(getApiKeyForActivity('clinic')).toBe('test-dental-key');
    expect(getApiKeyForActivity('imaging_center')).toBe('test-imaging-key');
    expect(getApiKeyForActivity('dental_lab')).toBe('test-lab-key');
  });

  it('throws when that activity-specific key is missing', () => {
    vi.stubEnv('GEMINI_API_KEY_DENTAL', '');
    vi.stubEnv('GEMINI_API_KEY_IMAGING', '');
    vi.stubEnv('GEMINI_API_KEY_LAB', '');

    expect(() => getApiKeyForActivity('clinic')).toThrow('Missing API key for activity: clinic');
    expect(() => getApiKeyForActivity('imaging_center')).toThrow('Missing API key for activity: imaging_center');
    expect(() => getApiKeyForActivity('dental_lab')).toThrow('Missing API key for activity: dental_lab');
  });
});
