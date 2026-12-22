import { NextResponse } from 'next/server';
import { z } from 'zod';
import { buildSalesPrompt, SALES_PLANS, type SalesChatMessage } from '@/lib/ai/prompts/salesPrompt';
import { generateWithFailover } from '@/lib/ai/resilience';
import { ensureAIProviders } from '@/lib/ai/providers/registry';
import { logEvent } from '@/lib/server/logging';
import { RateLimiter, getClientId } from '@/lib/services/gateway/security/rate-limiter';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const salesMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(2000),
});

const requestSchema = z.object({
  messages: z.array(salesMessageSchema).min(1).max(12),
});

const salesLimiter = new RateLimiter(20, 60_000);
const SALES_PROVIDER_CHAIN = ['gemini', 'groq'] as const;
const ACTUAL_BOOKING_REQUEST = /(?:أريد|بدي|أحتاج)\s+(?:(?:أن|ان)\s+)?(?:أحجز|احجز|حجز|موعد)|(?:أبحث عن)\s+(?:موعد|حجز)|(?:احجز|حجز)\s+(?:لي|للمريض)/i;
const BOOKING_DETAILS = /(?:للمريض|اسم المريض|بتاريخ|في الساعة|موعد يوم|موعد الساعة|(?:اليوم|غداً|بكرا)\s+(?:الساعة|موعد))/i;
const MECHANISM_QUESTION = /(?:كيف|ما|هل|شو)\s+.*(?:يحجز|الحجز|الحجوزات|يعمل|تعمل|يتم)/i;
const PRICE_REQUEST = /(?:سعر|أسعار|تكلفة|اشتراك|بكم|قديش|price|pricing|cost|fee|how\s+much)/i;
const AFTER_HOURS_NEED = /بعد الدوام|خارج الدوام|بعد الإغلاق|تأخر الرد|ما\s*(?:حدا|حد|أحد)\s*يرد|لا\s*يرد/i;
const APPOINTMENT_NEED = /حجز|موعد|مواعيد|جدول/i;
const RECEPTION_NEED = /استقبال|موظف(?:ة)?\s*استقبال|ضغط\s*(?:على\s*)?الفريق/i;

const BOOKING_REDIRECT_MESSAGE = 'أنا بوت مبيعات للمنصة ولا أحجز مواعيد المرضى. استخدم مساعد الاستقبال عبر /ask لإتمام الحجز.';
const SALES_PRICE_MESSAGE = [
  'الأسعار الشهرية المعروضة بحسب الخطة:',
  ...SALES_PLANS.map((plan) => `• ${plan.name}: ${plan.monthlyPrice}/شهر.`),
  'التجربة مجانية لمدة 30 يوماً ضمن حدود الخطة التجريبية وبدون بطاقة ائتمانية. ابدأ التسجيل: /register.',
].join('\n');

function hasCompletePriceReply(message: string): boolean {
  const includesAllPrices = SALES_PLANS.every((plan) => message.includes(plan.monthlyPrice));
  const includesUnsupportedOffer = /(?:عرض التأسيس|سعر تأسيسي|السعر الأصلي|\$99|\$179|\$299|مدى الحياة|مقاعد تأسيسية)/i.test(message);
  return includesAllPrices && !includesUnsupportedOffer;
}

function salesFallbackFor(message: string): string {
  if (PRICE_REQUEST.test(message)) return SALES_PRICE_MESSAGE;
  if (AFTER_HOURS_NEED.test(message)) {
    return 'إذا كانت استفسارات المرضى تصل بعد الدوام، يستطيع مساعد المحادثة الإجابة بالاعتماد على معلومات عيادتك المنشورة وتوجيه المريض لطلب موعد وفق إعداداتك. لا يعني ذلك استقبال المكالمات الهاتفية تلقائياً. هل هذا هو التحدي الأبرز لديكم؟';
  }
  if (APPOINTMENT_NEED.test(message)) {
    return 'يمكن للمريض بدء طلب موعد عبر صفحة العيادة ومساعد المحادثة. يعتمد عرض الخدمات والأوقات وحالة التأكيد على إعدادات العيادة. هل تريد تنظيم استقبال الطلبات أم ضبط التوفر؟';
  }
  if (RECEPTION_NEED.test(message)) {
    return 'يساعد Dentairec في الرد على الأسئلة المتكررة عبر المحادثة وتوجيه المرضى إلى طلب موعد اعتماداً على معلومات العيادة. لا يحل ذلك محل جميع مهام موظف الاستقبال أو المكالمات. أي جزء يستهلك وقت فريقك أكثر؟';
  }
  return 'أفهم أنك تبحث عن حل عملي لعيادتك. يربط Dentairec صفحة العيادة بمساعد محادثة يستند إلى المعلومات التي تنشرها العيادة ويساعد على تنظيم طلبات المواعيد. ما الأولوية لديكم: الرد على الاستفسارات أم تنظيم الطلبات؟';
}

function responseForBookingRequest() {
  return NextResponse.json({
    message: BOOKING_REDIRECT_MESSAGE,
    redirectTo: '/ask',
    cta: { label: 'اذهب إلى مساعد الاستقبال', href: '/ask' },
    provider: 'guardrail',
  });
}

export async function POST(request: Request) {
  if (!salesLimiter.isAllowed(getClientId(request))) {
    return NextResponse.json(
      { error: 'لقد أرسلت رسائل كثيرة بسرعة. انتظر قليلاً ثم أعد المحاولة.' },
      { status: 429, headers: { 'Retry-After': '60' } },
    );
  }

  let latestUserText = '';
  try {
    const body = await request.json();
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'بيانات المحادثة غير صالحة.' }, { status: 400 });
    }

    const messages = parsed.data.messages as SalesChatMessage[];
    const latestUserMessage = [...messages].reverse().find((message) => message.role === 'user');
    if (!latestUserMessage) {
      return NextResponse.json({ error: 'أرسل رسالة للمتابعة.' }, { status: 400 });
    }

    const text = latestUserMessage.content;
    latestUserText = text;
    const isMechanismQuestion = MECHANISM_QUESTION.test(text) || /(?:آلية|طريقة|اشرح)/i.test(text);
    const isActualBookingRequest = ACTUAL_BOOKING_REQUEST.test(text) || BOOKING_DETAILS.test(text);
    if (isActualBookingRequest && !isMechanismQuestion) {
      return responseForBookingRequest();
    }

    // The route owns its provider registration and never imports the clinic
    // orchestrator. The allowed list keeps this public bot isolated to the
    // requested free-tier chain: Gemini first, Groq second.
    ensureAIProviders();

    if (!process.env.GEMINI_API_KEY && !process.env.GROQ_API_KEY) {
      return NextResponse.json({
        message: salesFallbackFor(text),
        cta: { label: 'ابدأ الآن', href: '/register' },
        provider: 'fallback',
        degraded: true,
      });
    }

    const isPriceRequest = PRICE_REQUEST.test(latestUserMessage.content);
    const result = await generateWithFailover({
      prompt: `${buildSalesPrompt(messages)}${isPriceRequest ? '\n\nأولوية قصوى: أجب عن السعر مباشرة، واذكر الباقات الثلاث والتجربة المجانية فقط. لا تضف أرقام خسائر أو مقارنة تكاليف أو ROI.' : ''}`,
      maxTokens: 520,
      temperature: 0.55,
      preferredProviderId: 'gemini',
      allowedProviderIds: SALES_PROVIDER_CHAIN,
    });

    const generatedMessage = result.text.trim();
    const message = isPriceRequest && !hasCompletePriceReply(generatedMessage)
      ? salesFallbackFor(text)
      : generatedMessage || salesFallbackFor(text);

    return NextResponse.json({
      message,
      cta: { label: 'ابدأ الآن', href: '/register' },
      provider: result.providerId,
    });
  } catch (error) {
    logEvent('sales_bot_generation_failed', {
      route: '/api/public/ai/sales-bot',
      provider_chain: SALES_PROVIDER_CHAIN,
      error: error instanceof Error ? error.message : String(error),
    }, 'error');

    return NextResponse.json({
      message: salesFallbackFor(latestUserText),
      cta: { label: 'ابدأ الآن', href: '/register' },
      provider: 'fallback',
      degraded: true,
    });
  }
}
