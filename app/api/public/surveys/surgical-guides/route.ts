import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase/admin';

const SURVEY_SLUG = 'surgical-guides';
const CLINIC_SLUG = 'amal-x-ray-center';

const answerSchema = z.object({
  usage: z.string().min(1).max(120),
  value_cases: z.array(z.string().min(1).max(180)).min(1).max(5),
  planning: z.string().min(1).max(180),
  cooperation: z.string().min(1).max(180),
  specifications: z.array(z.string().min(1).max(220)).min(1).max(5),
  adoption: z.string().min(1).max(180),
  monthly_cases: z.string().min(1).max(120),
  delivery_notes: z.string().max(4000),
  suggestions: z.string().max(4000),
});

const submissionSchema = z.object({
  doctor_name: z.string().trim().min(2).max(160),
  answers: answerSchema,
}).strict();

function normalizeName(value: string) {
  return value
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('ar');
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = submissionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'بيانات الاستطلاع غير مكتملة.' }, { status: 400 });
  }

  const { data: clinic, error: clinicError } = await supabaseAdmin
    .from('clinics')
    .select('id')
    .eq('slug', CLINIC_SLUG)
    .is('deleted_at', null)
    .maybeSingle();

  if (clinicError || !clinic) {
    return NextResponse.json({ error: 'تعذر تهيئة الاستطلاع حالياً.' }, { status: 503 });
  }

  const { error } = await supabaseAdmin.from('survey_responses').insert({
    survey_slug: SURVEY_SLUG,
    doctor_name: parsed.data.doctor_name,
    doctor_name_normalized: normalizeName(parsed.data.doctor_name),
    answers: parsed.data.answers,
    clinic_id: clinic.id,
  });

  if (error) {
    return NextResponse.json({ error: 'تعذر حفظ الإجابة. حاولوا مرة أخرى.' }, { status: 500 });
  }

  return NextResponse.json({ data: { message: 'شكراً لرأيك! سنوافيكم عند إطلاق الخدمة.' } }, { status: 201 });
}
