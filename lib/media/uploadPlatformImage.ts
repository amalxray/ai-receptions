const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

type UploadResponse = {
  data?: { url?: string };
  error?: string;
};

export async function uploadPlatformImage(file: File): Promise<string> {
  if (file.size <= 0 || file.size > MAX_BYTES) {
    throw new Error('يجب أن يكون حجم الصورة بين 1 بايت و5 ميغابايت.');
  }
  if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
    throw new Error('صيغة الصورة غير مدعومة. استخدم JPG أو PNG أو WebP أو GIF.');
  }

  const formData = new FormData();
  formData.append('file', file);
  const response = await fetch('/api/admin/upload', { method: 'POST', body: formData });
  const body = await response.json().catch(() => null) as UploadResponse | null;
  if (!response.ok || !body?.data?.url) {
    throw new Error(body?.error ?? 'تعذر رفع الصورة. حاول مرة أخرى.');
  }

  return body.data.url;
}
