import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { fileTypeFromBuffer } from 'file-type';
import {
  canUploadImagingImage,
  IMAGING_IMAGE_MAX_BYTES,
  IMAGING_IMAGE_MIME_EXTENSIONS,
  isImagingMediaKey,
} from '@/lib/landing/imaging-media';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { logEvent } from '@/lib/server/logging';
import { supabaseAdmin } from '@/lib/supabase/admin';

const BUCKET = 'landing-page-media';

export async function POST(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'غير مصرّح' }, { status: gate.status });

  let storagePath: string | null = null;
  try {
    const form = await req.formData();
    const sectionKey = form.get('section_key');
    const file = form.get('file');
    if (typeof sectionKey !== 'string' || !isImagingMediaKey(sectionKey)) {
      return NextResponse.json({ error: 'قسم الصورة غير معروف' }, { status: 400 });
    }
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'اختر صورة للرفع' }, { status: 400 });
    }
    if (!canUploadImagingImage(file.type, file.size)) {
      return NextResponse.json(
        { error: 'اختر WebP أو AVIF أو PNG أو JPG بحجم أقل من 2 ميجابايت' },
        { status: 400 },
      );
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const detectedType = await fileTypeFromBuffer(bytes);
    if (!detectedType || detectedType.mime !== file.type || !IMAGING_IMAGE_MIME_EXTENSIONS[detectedType.mime]) {
      return NextResponse.json({ error: 'محتوى الملف لا يطابق نوع صورة مدعوماً' }, { status: 400 });
    }
    if (bytes.byteLength >= IMAGING_IMAGE_MAX_BYTES) {
      return NextResponse.json({ error: 'يجب أن يكون حجم الصورة أقل من 2 ميجابايت' }, { status: 400 });
    }

    const extension = IMAGING_IMAGE_MIME_EXTENSIONS[detectedType.mime];
    storagePath = `imaging/${sectionKey}/${randomUUID()}.${extension}`;
    const { error: uploadError } = await supabaseAdmin.storage.from(BUCKET).upload(storagePath, bytes, {
      cacheControl: '31536000',
      contentType: detectedType.mime,
      upsert: false,
    });
    if (uploadError) throw new Error(uploadError.message);

    const { data } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(storagePath);
    return NextResponse.json({ data: { url: data.publicUrl, path: storagePath } }, { status: 201 });
  } catch (error) {
    if (storagePath) {
      const { error: cleanupError } = await supabaseAdmin.storage.from(BUCKET).remove([storagePath]);
      if (cleanupError) {
        logEvent('admin_imaging_media_upload_cleanup_error', {
          storagePath,
          error: cleanupError.message,
        }, 'error');
      }
    }
    logEvent('admin_imaging_media_upload_error', { error: error instanceof Error ? error.message : String(error) }, 'error');
    return NextResponse.json({ error: 'تعذر رفع الصورة إلى مساحة المنصة' }, { status: 500 });
  }
}
