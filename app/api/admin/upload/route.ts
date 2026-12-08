import { NextResponse } from 'next/server';
import { fileTypeFromBuffer } from 'file-type';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { randomUUID } from 'crypto';

const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};
const MAX_BYTES = 5 * 1024 * 1024;

/** POST /api/admin/upload — multipart file → public bucket, returns url. */
export async function POST(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });
  try {
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return NextResponse.json({ error: 'file required' }, { status: 400 });
    if (file.size <= 0 || file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'يجب أن يكون حجم الصورة بين 1 بايت و5 ميغابايت' }, { status: 400 });
    }
    const ext = MIME_EXT[file.type];
    if (!ext) {
      return NextResponse.json({ error: 'Unsupported image type' }, { status: 400 });
    }
    const detectedType = await fileTypeFromBuffer(Buffer.from(await file.arrayBuffer()));
    if (detectedType?.mime !== file.type) {
      return NextResponse.json({ error: 'Unsupported image type' }, { status: 400 });
    }
    const path = `platform/ask/${randomUUID()}${ext}`;
    const { error: upErr } = await supabaseAdmin.storage
      .from('clinic-public-media')
      .upload(path, file, { cacheControl: '31536000', contentType: file.type ?? 'application/octet-stream', upsert: false });
    if (upErr) return NextResponse.json({ error: `upload failed: ${upErr.message}` }, { status: 400 });
    const publicUrl = `https://ixlsrurenboseoelwixs.supabase.co/storage/v1/object/public/clinic-public-media/${path}`;
    return NextResponse.json({ data: { url: publicUrl, path } }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error' }, { status: 500 });
  }
}
