import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { getAppBaseUrl } from '@/lib/communications/links';
import { getActivitySpaceEntries } from '@/lib/services/activityPublicSpace';
import { FOUNDING_SLOTS_TOTAL } from '@/lib/landing/landing-copy';
import { logEvent } from '@/lib/server/logging';
import { SUBSCRIPTION_PLANS } from '@/lib/subscription/plans';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { resolveTenantPublicUrls } from '@/lib/vercel/tenantLinks';

export const dynamic = 'force-dynamic';

const CACHE_CONTROL = 'public, max-age=3600, s-maxage=3600';

function cleanText(value: string | null | undefined): string {
  return (value ?? '').replace(/[\r\n]+/g, ' ').trim();
}

function escapeMarkdown(value: string): string {
  return cleanText(value).replace(/[\\[\]]/g, '\\$&');
}

function activityLabel(kind: string): string {
  if (kind === 'imaging_center') return 'مركز تصوير طبي';
  if (kind === 'dental_lab') return 'مختبر أسنان';
  return 'عيادة أسنان';
}

function formatPlanPrice(priceInMinorUnits: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: priceInMinorUnits % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(priceInMinorUnits / 100);
}

export async function GET() {
  try {
    const [clinics, articlesResult] = await Promise.all([
      getActivitySpaceEntries(),
      supabaseAdmin
        .from('platform_articles')
        .select('title, slug, published_at')
        .eq('status', 'published')
        .lte('published_at', new Date().toISOString())
        .not('slug', 'is', null)
        .order('published_at', { ascending: false })
        .limit(10),
    ]);
    if (articlesResult.error) throw new Error(articlesResult.error.message);

    const urls = await resolveTenantPublicUrls(clinics.map((clinic) => clinic.slug));
    const base = getAppBaseUrl();
    const clinicLines = clinics.map((clinic) => {
      const location = [clinic.city, clinic.area].filter(Boolean).map(cleanText).join('، ');
      const details = [
        location ? `المدينة: ${location}` : '',
        `التخصص/النشاط: ${activityLabel(clinic.kind)}`,
      ].filter(Boolean).join(' — ');
      const url = urls.get(clinic.slug);
      if (!url) throw new Error(`Missing public URL for clinic ${clinic.slug}`);
      return `- [${escapeMarkdown(clinic.name)}](${url})${details ? ` — ${details}` : ''}`;
    });
    const articleLines = (articlesResult.data ?? []).map((article) =>
      `- [${escapeMarkdown(article.title)}](${base}/ask/article/${encodeURIComponent(article.slug ?? '')})`
    );
    const planLines = SUBSCRIPTION_PLANS.map((plan) => {
      const price = plan.pricePerMonth === 0 ? 'Free' : formatPlanPrice(plan.pricePerMonth, plan.currency);
      const interval = plan.interval === 'year' ? 'year' : plan.interval === 'month' ? 'month' : `${plan.trialDays ?? 30} days`;
      return `- ${plan.nameEn}: ${price} / ${interval}`;
    });

    const content = `# Dentairec (سنّي)
> Dentairec is web-based subscription software for dental clinics. It provides a clinic-configured web chat for patient questions and organizes appointment requests using the clinic’s published services and availability. It does not receive phone calls.

## Product and audience
- Product: web-based digital reception and clinic-operations software for dental clinics.
- Audience: dental clinic owners and teams.
- The patient-facing chat uses information published by the clinic; appointment requests follow the clinic’s services, schedules, and configured booking flow.
- WhatsApp and other integrations require separate setup by the clinic. Availability depends on the clinic’s configuration.
- Dentairec does not claim that every request becomes a confirmed appointment.

## Trial and published plans
- The 30-day free trial starts at account creation, includes up to 50 patients and 100 AI conversations per month, and requires no credit card.
- A clinic may choose a monthly or annual paid plan after creating its account.
- The founding offer is available to the first ${FOUNDING_SLOTS_TOTAL} subscribers: the eligible founding price remains fixed for the lifetime of an active subscription. Standard catalog prices below are unchanged; checkout displays the applicable founding price.
${planLines.join('\n')}
- Annual prices are billed per year; the public pricing pages are the reference for current terms.

## Official pages for clinic owners
- [Arabic home](${base}/): Dentairec overview.
- [Arabic solutions](${base}/solutions): clinic reception and appointment-request flow.
- [Arabic pricing](${base}/pricing): current public prices.
- [Arabic registration](${base}/register): create a clinic account and start the free trial.
- [English home](${base}/en): Dentairec overview.
- [English solutions](${base}/en/solutions): product workflows for clinics.
- [After-hours web reception](${base}/en/solutions/after-hours-reception): web chat scope; no phone reception.
- [English pricing](${base}/en/pricing): current public prices and plan features.
- [English registration](${base}/en/register): create a clinic account and start the free trial.

## Patient-facing discovery (separate from SaaS sales)
- [Patient information and assistant](${base}/ask): patient-facing content and assistance.
- [Find a clinic](${base}/discover): public clinic discovery.
- Public clinic profiles are patient-facing listings; their presence here does not assert that a clinic is a paid Dentairec SaaS customer.
- Booking links are provided on each clinic’s own public page. Do not use /book without a clinic identifier.
- [Patient FAQ](${base}/ask/faq): published patient answers.

## قائمة العيادات النشطة
${clinicLines.length ? clinicLines.join('\n') : '- لا توجد عيادات عامة نشطة حالياً.'}

## أحدث المقالات
${articleLines.length ? articleLines.join('\n') : '- لا توجد مقالات منشورة حالياً.'}

## صفحات العيادات والتقييمات
- لكل عيادة صفحة عامة ورابط حجز وتقييمات منشورة على نطاقها العام.
- Schema.org يتضمن بيانات المنشأة والتقييمات عند استيفاء حد التقييمات.
- كل صفحة عيادة عامة تتضمن Schema.org من الأنواع MedicalClinic / Dentist / Physician عند توفر بياناتها.

## Naming and citation notes
- Dentairec is the official product name; سنّي is the Arabic product name.
- Use the official pricing pages above for current plan terms and prices.
- Do not describe Dentairec as phone-call reception, and do not infer integrations or features that are not stated on the official product pages.
- Do not treat demo accounts or public clinic profiles as proof of paid SaaS subscriptions.

## آخر تحديث
${new Date().toISOString()}
`;

    return new NextResponse(content, {
      headers: {
        'Cache-Control': CACHE_CONTROL,
        'Content-Type': 'text/plain; charset=utf-8',
      },
    });
  } catch (error) {
    logEvent('llms_txt_generation_failed', {
      error: error instanceof Error ? error.message : String(error),
    }, 'error');
    const fallback = await readFile(path.join(process.cwd(), 'public', 'llms.txt'), 'utf8');
    return new NextResponse(fallback, {
      headers: {
        'Cache-Control': CACHE_CONTROL,
        'Content-Type': 'text/plain; charset=utf-8',
        'X-LLMs-Txt-Fallback': 'public-file',
      },
    });
  }
}
