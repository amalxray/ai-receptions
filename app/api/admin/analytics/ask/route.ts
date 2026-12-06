import { NextResponse } from 'next/server';
import { ensureAIProviders } from '@/lib/ai/providers/registry';
import { generateWithFailover } from '@/lib/ai/resilience';
import { logEvent } from '@/lib/server/logging';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { buildAnalyticsReport } from '@/lib/services/analytics/reportBuilder';
import type { AnalyticsReport } from '@/lib/services/analytics/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const MAX_QUESTION_LENGTH = 1000;
const REPORT_DAYS = 30;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function currentReportPeriod(): { from: string; to: string } {
  const to = new Date();
  const from = new Date(to.getTime() - REPORT_DAYS * 24 * 60 * 60 * 1000);
  return { from: from.toISOString(), to: to.toISOString() };
}

function buildPrompt(question: string, report: AnalyticsReport): string {
  return [
    'أنت محلل بيانات إداري لمنصة العيادات. أجب باللغة العربية المهنية وباختصار.',
    'الأرقام الواردة في JSON أدناه محسوبة حتمياً في الخادم من قاعدة البيانات، وليست من إنشاء نموذج اللغة.',
    'استخدم JSON المرفق فقط. لا تخترع أرقاماً، ولا تعِد حساب مؤشرات جديدة، ولا تستنتج قيمة غير موجودة.',
    'اشرح المؤشرات ذات الصلة بالسؤال، ثم قدم توصيات عملية منفصلة. اذكر اسم KPI عند الاستناد إلى رقم.',
    'إذا كانت قيمة KPI تساوي null فاذكر أن البيانات غير متاحة بدلاً من التخمين.',
    `الفترة الحالية: ${report.period.from} إلى ${report.period.to}`,
    `الفترة السابقة للمقارنة: ${report.previousPeriod.from} إلى ${report.previousPeriod.to}`,
    `بيانات KPI الحتمية بصيغة JSON:\n${JSON.stringify(report)}`,
    `سؤال المسؤول بصيغة JSON:\n${JSON.stringify({ question })}`,
  ].join('\n\n');
}

export async function POST(request: Request) {
  const authorization = await requirePlatformAdmin(request);
  if (!authorization.ok) {
    return NextResponse.json(
      { error: authorization.status === 401 ? 'Unauthorized' : 'Forbidden' },
      { status: authorization.status },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
  }

  const question = isRecord(body) && typeof body.question === 'string'
    ? body.question.trim()
    : '';
  if (!question || question.length > MAX_QUESTION_LENGTH) {
    return NextResponse.json(
      { error: 'QUESTION_REQUIRED', max_length: MAX_QUESTION_LENGTH },
      { status: 400 },
    );
  }

  try {
    const report = await buildAnalyticsReport(currentReportPeriod());
    ensureAIProviders();
    const result = await generateWithFailover({
      prompt: buildPrompt(question, report),
      maxTokens: 450,
      temperature: 0.2,
    });
    const answer = result.text.trim();
    if (!answer) throw new Error('Empty analytics response');

    logEvent('admin_analytics_agent_used', {
      admin_id: authorization.admin.id,
      deterministic_report: true,
    });
    return NextResponse.json({
      data: {
        answer,
        deterministic: true,
        sources: ['clinics', 'subscriptions', 'prospects', 'prospect_emails', 'patients', 'appointments', 'conversations', 'ai_usage'],
        period: report.period,
        previous_period: report.previousPeriod,
      },
    });
  } catch (error) {
    logEvent('admin_analytics_agent_failed', { error: error instanceof Error ? error.message : 'unknown_error' }, 'error');
    return NextResponse.json({ error: 'ANALYTICS_GENERATION_FAILED' }, { status: 502 });
  }
}
