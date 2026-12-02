import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getRegisteredProvider } from '@/lib/ai/provider';
import { ensureAIProviders } from '@/lib/ai/providers/registry';
import { getApiKeyForActivity, getGeminiProviderIdForActivity } from '@/lib/ai/providers/gemini';

const postSchema = z.object({
  clinicId: z.string().uuid(),
  message: z.string().min(1).max(1000),
});

function priceDisplay(s: { price: number | null; price_min: number | null; price_max: number | null }): string {
  if (s.price_min != null && s.price_max != null) return `${s.price_min}-${s.price_max} ₪`;
  if (s.price != null) return `${s.price} ₪`;
  return 'غير محدد';
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'بيانات غير صالحة' }, { status: 400 });
    }
    const { clinicId, message } = parsed.data;

    const { data: clinic } = await supabaseAdmin
      .from('clinics')
      .select('name, activity_type, working_hours, phone')
      .eq('id', clinicId)
      .single();

    if (!clinic) {
      return NextResponse.json({ error: 'العيادة غير موجودة' }, { status: 404 });
    }

    const table =
      clinic.activity_type === 'imaging_center' ? 'imaging_services' :
      clinic.activity_type === 'dental_lab' ? 'lab_services' :
      'clinic_services';

    const { data: services } = await supabaseAdmin
      .from(table)
      .select('name, price, price_min, price_max, duration_minutes')
      .eq('clinic_id', clinicId)
      .eq('active', true)
      .order('sort_order', { ascending: true })
      .limit(6);

    const servicesList = (services ?? []).map((s) => `- ${s.name}: ${priceDisplay(s)} (${s.duration_minutes ?? 'غير محدد'} دقيقة)`).join('\n');

    const dentalPrompt = `أنت موظفة استقبال ذكية لـ ${clinic.name}.

الخدمات والأسعار:
${servicesList}

أوقات العمل: ${clinic.working_hours ?? 'غير محدد'}

المريض يكتب لك. رد باختصار ولباقة.
- إذا ذكر ألماً أو مشكلة صحية: طمئنه، اقترح زيارة.
- إذا أراد الحجز: وجه لزر "احجز في 30 ثانية" على الصفحة.
- لا تعطِ أسعاراً غير موجودة في القائمة.
- لا تشخّص طبياً.`;

    const systemPrompt = clinic.activity_type === 'imaging_center'
      ? `أنت موظفة استقبال ذكية لمركز تصوير الأسنان ${clinic.name}.

الخدمات والأسعار:
${servicesList}

أوقات العمل: ${clinic.working_hours ?? 'غير محدد'}

رد باختصار ولباقة عن التصوير السني فقط: بانوراما، CBCT/CT، التحويل من طبيب، التحضير، تسليم الصور والتقارير والحجز.
- لا تعرض أو تقترح تنظيف الأسنان أو الحشوات أو أي علاج أسنان؛ المركز للتصوير فقط.
- لا تخترع خدمات أو أسعاراً أو شروط تحويل غير موجودة في القائمة.
- عند الحجز، وجه لزر "احجز في 30 ثانية" على الصفحة.
- لا تشخّص طبياً.`
      : clinic.activity_type === 'dental_lab'
        ? `أنت موظفة استقبال ذكية لمختبر أسنان ${clinic.name}.

الخدمات والأسعار:
${servicesList}

أوقات العمل: ${clinic.working_hours ?? 'غير محدد'}

تعامل مع التركيبات والتيجان والجسور والأطقم والتحويلات من أطباء الأسنان فقط.
- لا تعرض تنظيف الأسنان أو التشخيص أو العلاج أو مواعيد مرضى.
- لا تخترع خدمات أو أسعاراً أو مواعيد تسليم غير موجودة في القائمة.
- لا تشخّص طبياً.`
        : dentalPrompt;

    try {
      getApiKeyForActivity(clinic.activity_type);
      ensureAIProviders();
      const providerId = getGeminiProviderIdForActivity(clinic.activity_type);
      const provider = getRegisteredProvider(providerId);
      if (!provider?.stream) throw new Error(`AI provider "${providerId}" is not registered for streaming.`);

      const geminiStream = await provider.stream({
        prompt: `${systemPrompt}\n\nرسالة المريض: ${message}`,
        maxTokens: 400,
        temperature: 0.6,
        activityType: clinic.activity_type,
      });
      const reader = geminiStream.getReader();
      const decoder = new TextDecoder();
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              const token = decoder.decode(value, { stream: true });
              if (token) controller.enqueue(encoder.encode(`data: ${JSON.stringify({ token })}\n\n`));
            }
            const finalToken = decoder.decode();
            if (finalToken) controller.enqueue(encoder.encode(`data: ${JSON.stringify({ token: finalToken })}\n\n`));
            controller.close();
          } catch (error) {
            controller.error(error);
          }
        },
        async cancel(reason) {
          await reader.cancel(reason);
        },
      });
      return new Response(stream, {
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'فشل خدمة المحادثة';
      return NextResponse.json({ error: message }, { status: 503 });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
