import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  ensureAIProviders: vi.fn(),
  generateWithFailover: vi.fn(),
  logEvent: vi.fn(),
}));

vi.mock('@/lib/ai/providers/registry', () => ({
  ensureAIProviders: mocks.ensureAIProviders,
}));
vi.mock('@/lib/ai/resilience', () => ({
  generateWithFailover: mocks.generateWithFailover,
}));
vi.mock('@/lib/server/logging', () => ({
  logEvent: mocks.logEvent,
}));
vi.mock('@/lib/services/gateway/security/rate-limiter', () => ({
  RateLimiter: class {
    isAllowed() {
      return true;
    }
  },
  getClientId: () => 'sales-bot-test',
}));

import { POST } from '@/app/api/public/ai/sales-bot/route';
import { buildSalesPrompt } from '@/lib/ai/prompts/salesPrompt';

function request(message: string): Request {
  return new Request('https://example.test/api/public/ai/sales-bot', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: message }] }),
  });
}

async function responseFor(message: string) {
  const response = await POST(request(message));
  return { response, body: await response.json() as { message: string; cta?: { href: string }; provider?: string } };
}

describe('public sales bot fallback', () => {
  beforeEach(() => {
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('GROQ_API_KEY', '');
    mocks.ensureAIProviders.mockClear();
    mocks.generateWithFailover.mockReset();
    mocks.logEvent.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps purchase guidance grounded and distinguishes appointment requests from confirmed bookings', () => {
    const prompt = buildSalesPrompt([
      { role: 'user', content: 'كيف ينظم المرضى طلبات المواعيد؟' },
    ]);

    expect(prompt).toContain('لا تذكر إحصاءات خسائر');
    expect(prompt).toContain('قد يتطلب الطلب تأكيداً من العيادة');
    expect(prompt).not.toContain('5 مرضى يومياً');
    expect(prompt).not.toContain('يحجز له موعداً في قاعدة بيانات عيادتك');
  });

  it('does not promise SEO rankings, automatic patient acquisition, or an unverified founding price', () => {
    const prompt = buildSalesPrompt([
      { role: 'user', content: 'كيف ستجلب لي مرضى؟' },
    ]);

    expect(prompt).toContain('لا تصف Dentairec كخدمة SEO أو إعلانات أو اكتساب مرضى');
    expect(prompt).toContain('لا تصف هذه الأسعار بأنها أسعار تأسيسية أو مخفضة');
    expect(prompt).not.toContain('نضع معلومات عيادتك في مقدمة النتائج');
    expect(prompt).not.toContain('بعد كل موعد، نرسل بطاقة تقييم');
    expect(prompt).not.toContain('يحتفظ بسعر $39 مدى الحياة');
  });

  it('answers an after-hours clinic need instead of returning a generic price pitch', async () => {
    const { response, body } = await responseFor('تصلنا استفسارات المرضى بعد الدوام ولا يوجد من يرد');

    expect(response.status).toBe(200);
    expect(body.message).toContain('بعد الدوام');
    expect(body.message).toContain('معلومات عيادتك');
    expect(body.message).not.toContain('$39');
    expect(body.cta?.href).toBe('/register');
  });

  it('answers appointment questions with the configured-request caveat', async () => {
    const { body } = await responseFor('كيف أنظم حجز مواعيد عيادة الأسنان؟');

    expect(body.message).toContain('طلب موعد');
    expect(body.message).toContain('إعدادات العيادة');
    expect(body.message).not.toContain('يتأكد تلقائياً');
  });

  it('addresses receptionist workload without claiming to replace the whole team', async () => {
    const { body } = await responseFor('موظف الاستقبال مضغوط من كثرة الأسئلة المتكررة');

    expect(body.message).toContain('الأسئلة المتكررة');
    expect(body.message).toContain('لا يحل ذلك محل جميع مهام موظف الاستقبال');
    expect(body.message).not.toContain('يعمل مكان الموظف');
  });

  it('keeps the listed plan amounts and trial offer without unverified founding terms', async () => {
    const { body } = await responseFor('كم تكلفة الاشتراك؟');

    expect(body.message).toContain('$39');
    expect(body.message).toContain('$69');
    expect(body.message).toContain('$119');
    expect(body.message).toContain('30 يوماً');
    expect(body.message).not.toMatch(/\$99|\$179|\$299|عرض التأسيس|مدى الحياة|أهلية/);
    expect(body.message).not.toContain('بدون شروط');
    expect(body.message).not.toMatch(/آلاف الدولارات|ROI|5 مرضى/);
  });

  it('replaces generated price replies that reintroduce founding-price claims', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'configured');
    mocks.generateWithFailover.mockResolvedValue({
      text: 'الخطة الأساسية $39 بدلاً من $99، والمتقدمة $69، والمركز $119 مع تثبيت مدى الحياة.',
      providerId: 'gemini',
    });

    const { body } = await responseFor('كم تكلفة الاشتراك؟');

    expect(body.message).toContain('$39');
    expect(body.message).toContain('$69');
    expect(body.message).toContain('$119');
    expect(body.message).not.toMatch(/\$99|مدى الحياة|عرض التأسيس/);
  });

  it('uses the relevant fallback when every AI provider fails', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'configured');
    mocks.generateWithFailover.mockRejectedValue(new Error('provider unavailable'));

    const { response, body } = await responseFor('كيف أتعامل مع الرسائل بعد الإغلاق؟');

    expect(response.status).toBe(200);
    expect(body.provider).toBe('fallback');
    expect(body.message).toContain('بعد الدوام');
    expect(mocks.logEvent).toHaveBeenCalledWith(
      'sales_bot_generation_failed',
      expect.objectContaining({ route: '/api/public/ai/sales-bot' }),
      'error',
    );
  });
});
