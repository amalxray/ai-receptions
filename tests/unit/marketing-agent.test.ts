import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/ai/providers/registry', () => ({
  ensureAIProviders: vi.fn(),
}));

vi.mock('@/lib/ai/resilience', () => ({
  generateWithFailover: vi.fn(),
}));

import { ensureAIProviders } from '@/lib/ai/providers/registry';
import { generateWithFailover } from '@/lib/ai/resilience';
import {
  buildImagingCenterEmail,
  generateBlogArticle,
  generateStructuredBlogArticle,
  generateClinicPromoEmail,
  generateProspectOutreachEmail,
  generateFollowUpEmail1,
  generateFollowUpEmail2,
  generateLinkedInPost,
  regenerateProspectEmail,
  generateSalesEmail,
} from '@/lib/services/marketing/marketing-agent';
import { PLATFORM_LINKS, PLATFORM_LINKS_ARABIC_BLOCK } from '@/lib/communications/platformLinks';
import { DEFAULT_WHATSAPP_MESSAGE } from '@/lib/communications/whatsappTemplates';

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(generateWithFailover).mockResolvedValue({
    text: ' محتوى تسويقي تجريبي ',
    providerId: 'openai',
  });
});

describe('marketing agent', () => {
  it('restricts scheduled structured article generation to Groq when requested', async () => {
    vi.mocked(generateWithFailover).mockResolvedValueOnce({
      text: JSON.stringify({
        title: 'عنوان',
        excerpt: 'مقتطف',
        content: '<p>محتوى</p>',
        category: 'صحة الفم',
        tags: ['أسنان'],
        seo_title: 'عنوان SEO',
        seo_description: 'وصف SEO',
      }),
      providerId: 'groq',
    });

    await generateStructuredBlogArticle({
      topic: 'صحة الأسنان',
      providerId: 'groq',
      model: 'openai/gpt-oss-20b',
    });

    expect(generateWithFailover).toHaveBeenCalledWith(expect.objectContaining({
      preferredProviderId: 'groq',
      allowedProviderIds: ['groq'],
      model: 'openai/gpt-oss-20b',
      maxTokens: 4000,
    }));
    expect(vi.mocked(generateWithFailover).mock.calls[0][0]).not.toHaveProperty('responseFormat');
  });

  it('generates LinkedIn content through the provider registry with Dentairec context', async () => {
    await expect(generateLinkedInPost('إدارة المكالمات', 'أطباء الأسنان'))
      .resolves.toBe('محتوى تسويقي تجريبي');

    expect(ensureAIProviders).toHaveBeenCalledOnce();
    expect(generateWithFailover).toHaveBeenCalledWith(expect.objectContaining({
      prompt: expect.stringContaining('30–38%'),
    }));
    expect(vi.mocked(generateWithFailover).mock.calls[0][0].prompt)
      .toContain('أطباء الأسنان');
  });

  it('uses the supplied clinic context instead of platform context for clinic LinkedIn content', async () => {
    const clinicContext = {
      clinic: { name: 'Al Noor Clinic', location: 'Nablus' },
      services: [{
        name: 'Teeth cleaning',
        description: 'Professional dental cleaning',
        publicPricing: { pricingType: 'fixed', price: 50, minimum: null, maximum: null },
      }],
      knowledge: ['Appointments are available during clinic hours.'],
    };

    await generateLinkedInPost('Dental hygiene', 'Local patients', clinicContext);

    const prompt = vi.mocked(generateWithFailover).mock.calls[0][0].prompt;
    expect(prompt).toContain('Al Noor Clinic');
    expect(prompt).toContain('Professional dental cleaning');
    expect(prompt).toContain('Appointments are available during clinic hours.');
    expect(prompt).not.toContain('30–38%');
  });

  it('includes clinic knowledge in clinic promotional emails', async () => {
    const clinicContext = {
      clinic: { name: 'Al Noor Clinic', location: 'Nablus' },
      services: [{
        name: 'Teeth cleaning',
        description: 'Professional dental cleaning',
        publicPricing: { pricingType: 'fixed', price: 50, minimum: null, maximum: null },
      }],
      knowledge: ['The clinic offers evening appointments.'],
    };

    await generateClinicPromoEmail(
      'Al Noor Clinic',
      'Dr Noor',
      'Teeth cleaning',
      'Free consultation',
      clinicContext,
    );

    const prompt = vi.mocked(generateWithFailover).mock.calls[0][0].prompt;
    expect(prompt).toContain('Al Noor Clinic');
    expect(prompt).toContain('The clinic offers evening appointments.');
    expect(prompt).toContain('Teeth cleaning');
  });

  it('returns the complete clinic-management sales email without placeholders', async () => {
    const email = await generateSalesEmail('عيادة النور', 'د. سارة', 'متابعة بعد التواصل');

    expect(email).toContain('السادة/ فريق عيادة النور المحترمين،');
    expect(email).toContain('1️⃣ وكلاء رقميون 24/7');
    expect(email).toContain('47 مدينة');
    expect(email).toContain(PLATFORM_LINKS.showcaseImaging);
    expect(email).toContain('wa.me/970569509093');
    expect(email).toContain('info@dentairec.com');
    expect(email).toContain('واتساب: +970569509093');
    expect(email.split(PLATFORM_LINKS.showcaseImaging)).toHaveLength(2);
    expect(email).not.toMatch(/\[[^\]]+\]/);
    expect(generateWithFailover).not.toHaveBeenCalled();
  });

  it('personalizes prospect outreach with the doctor and clinic note', () => {
    const email = generateProspectOutreachEmail(
      'عيادة النور',
      'د. سارة',
      'مهتمة بتحسين متابعة المرضى',
    );

    expect(email).toContain('إلى د. سارة وفريق عيادة النور المحترمين،');
    expect(email).toContain('يسرّنا التعرف إلى احتياجات عيادتكم وتقديم عرض يناسبها.');
    expect(email).not.toContain('مهتمة بتحسين متابعة المرضى');
    expect(email).toContain(PLATFORM_LINKS_ARABIC_BLOCK);
  });

  it('keeps all five platform links in the shared links block and WhatsApp template', () => {
    const links = [
      PLATFORM_LINKS.home,
      PLATFORM_LINKS.ask,
      PLATFORM_LINKS.discover,
      PLATFORM_LINKS.showcaseImaging,
      PLATFORM_LINKS.whatsapp,
    ];

    expect(PLATFORM_LINKS_ARABIC_BLOCK.match(/https:\/\//g)).toHaveLength(5);
    for (const link of links) {
      expect(PLATFORM_LINKS_ARABIC_BLOCK).toContain(link);
      expect(DEFAULT_WHATSAPP_MESSAGE).toContain(link);
    }
  });

  it('adds the shared links block once to each email template', async () => {
    const emails = [
      await generateSalesEmail('عيادة النور', 'د. سارة', 'متابعة بعد التواصل'),
      generateFollowUpEmail1('عيادة النور', 'https://example.test/unsubscribe/token'),
      generateFollowUpEmail2('عيادة النور', 'https://example.test/unsubscribe/token'),
      buildImagingCenterEmail('عيادة الاختبار'),
    ];

    for (const email of emails) {
      expect(email).toContain(PLATFORM_LINKS_ARABIC_BLOCK);
      expect(email.split(PLATFORM_LINKS.showcaseImaging)).toHaveLength(2);
      expect(email).toContain('https://wa.me/970569509093');
    }
  });

  it('creates an imaging-center email with the requested service details', () => {
    const email = buildImagingCenterEmail('عيادة الاختبار');

    expect(email).toContain('مرحباً فريق عيادة الاختبار،');
    expect(email).toContain('تصوير CBCT ثلاثي الأبعاد');
    expect(email).toContain('DICOM');
    expect(email).toContain('amal-x-ray-center.dentairec.com');
  });

  it('regenerates a prospect email using Gemini-preferred failover and parses fenced JSON', async () => {
    vi.mocked(generateWithFailover).mockResolvedValueOnce({
      text: '```json\n{"subject":"عنوان جديد","body":"نص جديد"}\n```',
      providerId: 'gemini',
    });

    await expect(regenerateProspectEmail({
      clinicName: 'عيادة النور',
      currentSubject: 'العنوان الحالي',
      currentBody: 'النص الحالي',
      instructions: 'اجعل الرسالة أقصر',
    })).resolves.toEqual({ subject: 'عنوان جديد', body: 'نص جديد' });

    expect(ensureAIProviders).toHaveBeenCalledOnce();
    expect(generateWithFailover).toHaveBeenCalledWith(expect.objectContaining({
      preferredProviderId: 'gemini',
      responseFormat: 'json',
      maxTokens: 2000,
      temperature: 0.5,
      prompt: expect.stringContaining('عيادة النور'),
    }));
    const prompt = vi.mocked(generateWithFailover).mock.calls[0][0].prompt;
    expect(prompt).toContain('اجعل الرسالة أقصر');
    expect(prompt).toContain(PLATFORM_LINKS_ARABIC_BLOCK);
    expect(prompt).toContain('كائن JSON واحداً صحيحاً فقط');
    expect(prompt).toContain('اهرب أسطر body الجديدة بصيغة \\n');
    expect(prompt.split(PLATFORM_LINKS.showcaseImaging)).toHaveLength(2);
  });

  it('parses a clean JSON response directly', async () => {
    vi.mocked(generateWithFailover).mockResolvedValueOnce({
      text: '{"subject":"x","body":"y"}',
      providerId: 'groq',
    });

    await expect(regenerateProspectEmail({
      clinicName: 'عيادة النور',
      currentSubject: 'العنوان الحالي',
      currentBody: 'النص الحالي',
      instructions: 'اختصر',
    })).resolves.toEqual({ subject: 'x', body: 'y' });
  });

  it('parses JSON preceded by a json label', async () => {
    vi.mocked(generateWithFailover).mockResolvedValueOnce({
      text: 'json\n{"subject":"x","body":"y"}\n',
      providerId: 'groq',
    });

    await expect(regenerateProspectEmail({
      clinicName: 'عيادة النور',
      currentSubject: 'العنوان الحالي',
      currentBody: 'النص الحالي',
      instructions: 'اختصر',
    })).resolves.toEqual({ subject: 'x', body: 'y' });
  });

  it('extracts JSON following an Arabic introduction', async () => {
    vi.mocked(generateWithFailover).mockResolvedValueOnce({
      text: 'إليك الرسالة المطلوبة:\n{"subject":"x","body":"y"}',
      providerId: 'groq',
    });

    await expect(regenerateProspectEmail({
      clinicName: 'عيادة النور',
      currentSubject: 'العنوان الحالي',
      currentBody: 'النص الحالي',
      instructions: 'اختصر',
    })).resolves.toEqual({ subject: 'x', body: 'y' });
  });

  it('classifies provider failures', async () => {
    vi.mocked(generateWithFailover).mockRejectedValueOnce(new Error('Groq unavailable (503)'));

    await expect(regenerateProspectEmail({
      clinicName: 'عيادة النور',
      currentSubject: 'العنوان الحالي',
      currentBody: 'النص الحالي',
      instructions: 'اختصر',
    })).rejects.toMatchObject({
      name: 'ProspectEmailRegenerateError',
      code: 'provider_failed',
    });
  });

  it('classifies malformed AI JSON as invalid_json', async () => {
    vi.mocked(generateWithFailover).mockResolvedValueOnce({
      text: 'ليس JSON صالحاً',
      providerId: 'groq',
    });

    await expect(regenerateProspectEmail({
      clinicName: 'عيادة النور',
      currentSubject: 'العنوان الحالي',
      currentBody: 'النص الحالي',
      instructions: 'اختصر',
    })).rejects.toMatchObject({ code: 'invalid_json' });
  });

  it('classifies valid JSON without subject or body as missing_fields', async () => {
    vi.mocked(generateWithFailover).mockResolvedValueOnce({
      text: '{"subject":"عنوان فقط"}',
      providerId: 'groq',
    });

    await expect(regenerateProspectEmail({
      clinicName: 'عيادة النور',
      currentSubject: 'العنوان الحالي',
      currentBody: 'النص الحالي',
      instructions: 'اختصر',
    })).rejects.toMatchObject({ code: 'missing_fields' });
  });

  it('extracts subject and body when the response omits JSON braces', async () => {
    vi.mocked(generateWithFailover).mockResolvedValueOnce({
      text: '"subject": "عنوان جديد", "body": "نص جديد"',
      providerId: 'groq',
    });

    await expect(regenerateProspectEmail({
      clinicName: 'عيادة النور',
      currentSubject: 'العنوان الحالي',
      currentBody: 'النص الحالي',
      instructions: 'اختصر',
    })).resolves.toEqual({ subject: 'عنوان جديد', body: 'نص جديد' });
  });

  it('recovers complete fields from an incomplete JSON object and decodes escapes', async () => {
    vi.mocked(generateWithFailover).mockResolvedValueOnce({
      text: '{"subject":"عنوان جديد","body":"سطر أول\\nسطر ثانٍ مع } داخل النص"',
      providerId: 'groq',
    });

    await expect(regenerateProspectEmail({
      clinicName: 'عيادة النور',
      currentSubject: 'العنوان الحالي',
      currentBody: 'النص الحالي',
      instructions: 'اختصر',
    })).resolves.toEqual({
      subject: 'عنوان جديد',
      body: 'سطر أول\nسطر ثانٍ مع } داخل النص',
    });
  });

  it('recovers fields when the provider emits literal newlines inside JSON strings', async () => {
    vi.mocked(generateWithFailover).mockResolvedValueOnce({
      text: `{"subject":"عنوان جديد","body":"السطر الأول
السطر الثاني"}`,
      providerId: 'groq',
    });

    await expect(regenerateProspectEmail({
      clinicName: 'عيادة النور',
      currentSubject: 'العنوان الحالي',
      currentBody: 'النص الحالي',
      instructions: 'اختصر',
    })).resolves.toEqual({
      subject: 'عنوان جديد',
      body: 'السطر الأول\nالسطر الثاني',
    });
  });

  it('parses escaped newlines in a JSON body', async () => {
    vi.mocked(generateWithFailover).mockResolvedValueOnce({
      text: '{"subject":"عنوان جديد","body":"السطر الأول\\nالسطر الثاني"}',
      providerId: 'groq',
    });

    await expect(regenerateProspectEmail({
      clinicName: 'عيادة النور',
      currentSubject: 'العنوان الحالي',
      currentBody: 'النص الحالي',
      instructions: 'اختصر',
    })).resolves.toEqual({
      subject: 'عنوان جديد',
      body: 'السطر الأول\nالسطر الثاني',
    });
  });

  it('classifies a truncated JSON response as invalid_json', async () => {
    vi.mocked(generateWithFailover).mockResolvedValueOnce({
      text: '{"subject":"x"',
      providerId: 'groq',
    });

    await expect(regenerateProspectEmail({
      clinicName: 'عيادة النور',
      currentSubject: 'العنوان الحالي',
      currentBody: 'النص الحالي',
      instructions: 'اختصر',
    })).rejects.toMatchObject({ code: 'invalid_json' });
  });

  it('classifies provider timeouts separately', async () => {
    vi.mocked(generateWithFailover).mockRejectedValueOnce(new Error('Groq request timed out'));

    await expect(regenerateProspectEmail({
      clinicName: 'عيادة النور',
      currentSubject: 'العنوان الحالي',
      currentBody: 'النص الحالي',
      instructions: 'اختصر',
    })).rejects.toMatchObject({ code: 'timeout' });
  });

  it('generates a blog article for the requested topic', async () => {
    await generateBlogArticle('تجربة المريض في العيادات');

    expect(vi.mocked(generateWithFailover).mock.calls[0][0].prompt)
      .toContain('تجربة المريض في العيادات');
  });

  it('returns validated structured blog fields from JSON output', async () => {
    const article = {
      title: 'العناية بصحة الأسنان',
      excerpt: 'نصائح عامة لصحة الفم.',
      content: '<h2>نصائح</h2><p>راجع طبيب الأسنان بانتظام.</p>',
      category: 'صحة الفم',
      tags: ['أسنان'],
      seo_title: 'دليل صحة الأسنان',
      seo_description: 'إرشادات عامة للعناية بالأسنان.',
    };
    vi.mocked(generateWithFailover).mockResolvedValueOnce({
      text: JSON.stringify(article),
      providerId: 'openai',
    });

    await expect(generateStructuredBlogArticle({
      topic: 'العناية بالأسنان',
      keywords: ['نظافة الفم'],
      targetAudience: 'الأهالي',
    })).resolves.toEqual(article);

    expect(generateWithFailover).toHaveBeenCalledWith(expect.objectContaining({
      prompt: expect.stringContaining('الأهالي'),
      maxTokens: 4000,
    }));
    expect(vi.mocked(generateWithFailover).mock.calls[0][0]).not.toHaveProperty('responseFormat');
  });

  it('retries malformed structured article JSON with a corrective prompt', async () => {
    const article = {
      title: 'العناية بصحة الأسنان',
      excerpt: 'نصائح عامة لصحة الفم.',
      content: '<h2>نصائح</h2><p>راجع طبيب الأسنان بانتظام.</p>',
      category: 'صحة الفم',
      tags: ['أسنان'],
      seo_title: 'دليل صحة الأسنان',
      seo_description: 'إرشادات عامة للعناية بالأسنان.',
    };
    vi.mocked(generateWithFailover)
      .mockResolvedValueOnce({ text: '{"title":"مقال غير مكتمل"', providerId: 'groq' })
      .mockResolvedValueOnce({ text: JSON.stringify(article), providerId: 'groq' });

    await expect(generateStructuredBlogArticle({
      topic: 'العناية بالأسنان',
      providerId: 'groq',
    })).resolves.toEqual(article);

    expect(generateWithFailover).toHaveBeenCalledTimes(2);
    expect(vi.mocked(generateWithFailover).mock.calls[1][0].prompt)
      .toContain('الناتج السابق لم يكن كائن JSON صالحاً ومكتملاً');
    expect(vi.mocked(generateWithFailover).mock.calls[1][0]).not.toHaveProperty('responseFormat');
  });

  it('rejects structured article output with missing required fields', async () => {
    vi.mocked(generateWithFailover)
      .mockResolvedValueOnce({
        text: '{"title":"عنوان فقط"}',
        providerId: 'openai',
      })
      .mockResolvedValueOnce({
        text: '{"title":"عنوان فقط"}',
        providerId: 'openai',
      });

    await expect(generateStructuredBlogArticle({ topic: 'موضوع' }))
      .rejects.toThrow('invalid article fields');
  });

  it('rejects empty input and empty provider responses', async () => {
    await expect(generateBlogArticle('  ')).rejects.toThrow('topic must not be empty');

    vi.mocked(generateWithFailover).mockResolvedValue({ text: '  ', providerId: 'openai' });
    await expect(generateBlogArticle('التسويق للعيادات'))
      .rejects.toThrow('The AI provider returned empty marketing content');
  });
});
