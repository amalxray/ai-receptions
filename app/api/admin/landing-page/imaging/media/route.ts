import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  IMAGING_MEDIA_SPECS,
  isImagingMediaKey,
  type ImagingMediaKey,
} from '@/lib/landing/imaging-media';
import { getLandingPageMedia } from '@/lib/services/landingPageMedia';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { logEvent } from '@/lib/server/logging';
import { getSupabaseCoreConfig } from '@/lib/supabase/config';
import { supabaseAdmin } from '@/lib/supabase/admin';

const mediaSchema = z.object({
  section_key: z.string().min(1),
  image_url: z.string().url().max(2048).nullable(),
  alt_text: z.string().trim().max(300),
  is_active: z.boolean(),
});

function isImagingStorageUrl(value: string, key: ImagingMediaKey): boolean {
  const { supabaseUrl } = getSupabaseCoreConfig();
  if (!supabaseUrl) return false;
  try {
    const expectedOrigin = new URL(supabaseUrl).origin;
    const url = new URL(value);
    return url.origin === expectedOrigin
      && url.pathname.startsWith(`/storage/v1/object/public/landing-page-media/imaging/${key}/`)
      && !url.search
      && !url.hash;
  } catch {
    return false;
  }
}

export async function GET(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'غير مصرّح' }, { status: gate.status });

  try {
    const media = await getLandingPageMedia();
    return NextResponse.json({
      data: IMAGING_MEDIA_SPECS.map((item) => media[item.section_key]),
    });
  } catch (error) {
    logEvent('admin_imaging_media_get_error', { error: error instanceof Error ? error.message : String(error) }, 'error');
    return NextResponse.json({ error: 'تعذر تحميل صور صفحة الأشعة' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'غير مصرّح' }, { status: gate.status });

  try {
    const body = await req.json();
    const parsed = z.object({ media: z.array(mediaSchema) }).safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'بيانات الصور غير صالحة', issues: parsed.error.issues }, { status: 400 });
    }

    const rows = parsed.data.media;
    const keys = new Set(rows.map((item) => item.section_key));
    if (rows.length === 0 || keys.size !== rows.length || rows.length > IMAGING_MEDIA_SPECS.length) {
      return NextResponse.json({ error: 'يجب إرسال تغيير واحد على الأقل دون تكرار' }, { status: 400 });
    }

    for (const row of rows) {
      if (!isImagingMediaKey(row.section_key)) {
        return NextResponse.json({ error: 'مفتاح صورة غير معروف' }, { status: 400 });
      }
      if (row.image_url && !isImagingStorageUrl(row.image_url, row.section_key)) {
        return NextResponse.json({ error: 'يجب أن تكون الصورة من مساحة صور المنصة' }, { status: 400 });
      }
    }

    const { error } = await supabaseAdmin.from('landing_page_media').upsert(
      rows.map((row) => ({
        ...row,
        updated_by: gate.admin.user_id === 'demo' ? null : gate.admin.user_id,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: 'section_key' },
    );
    if (error) throw new Error(error.message);

    revalidatePath('/imaging');
    logEvent('admin_imaging_media_updated', { by: gate.admin.email, count: rows.length });
    return NextResponse.json({ data: { ok: true } });
  } catch (error) {
    logEvent('admin_imaging_media_put_error', { error: error instanceof Error ? error.message : String(error) }, 'error');
    return NextResponse.json({ error: 'تعذر حفظ إعدادات صور صفحة الأشعة' }, { status: 500 });
  }
}
