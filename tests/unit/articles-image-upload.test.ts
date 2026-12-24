import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  fileTypeFromBuffer: vi.fn(),
  upload: vi.fn(),
}));

vi.mock('@/lib/services/platformAdmin', () => ({
  requirePlatformAdmin: mocks.requirePlatformAdmin,
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    storage: {
      from: vi.fn(() => ({ upload: mocks.upload })),
    },
  },
}));

vi.mock('file-type', () => ({
  fileTypeFromBuffer: mocks.fileTypeFromBuffer,
}));

import { POST } from '@/app/api/admin/upload/route';
import { uploadPlatformImage } from '@/lib/media/uploadPlatformImage';

function uploadRequest(file: File): Request {
  const form = new FormData();
  form.set('file', file);
  return new Request('http://localhost/api/admin/upload', { method: 'POST', body: form });
}

describe('POST /api/admin/upload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requirePlatformAdmin.mockResolvedValue({ ok: true });
    mocks.fileTypeFromBuffer.mockResolvedValue({ mime: 'image/png', ext: 'png' });
    mocks.upload.mockResolvedValue({ error: null });
  });

  it('uploads a verified image for platform article use', async () => {
    const response = await POST(uploadRequest(new File([new Uint8Array([1, 2, 3])], 'cover.png', { type: 'image/png' })));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      data: { url: expect.stringContaining('/platform/ask/'), path: expect.stringMatching(/^platform\/ask\/.+\.png$/) },
    });
    expect(mocks.upload).toHaveBeenCalledWith(
      expect.stringMatching(/^platform\/ask\/.+\.png$/),
      expect.any(File),
      expect.objectContaining({ contentType: 'image/png', upsert: false }),
    );
  });

  it('rejects non-image MIME types and oversized files before storage', async () => {
    const nonImage = await POST(uploadRequest(new File(['text'], 'notes.txt', { type: 'text/plain' })));
    const oversized = await POST(uploadRequest(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' })));

    expect(nonImage.status).toBe(400);
    expect(oversized.status).toBe(400);
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('rejects image MIME types when the file signature is not an image', async () => {
    mocks.fileTypeFromBuffer.mockResolvedValueOnce(undefined);

    const response = await POST(uploadRequest(new File(['not an image'], 'fake.png', { type: 'image/png' })));

    expect(response.status).toBe(400);
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('denies requests without platform admin access', async () => {
    mocks.requirePlatformAdmin.mockResolvedValueOnce({ ok: false, status: 403 });

    const response = await POST(uploadRequest(new File(['image'], 'cover.png', { type: 'image/png' })));

    expect(response.status).toBe(403);
    expect(mocks.upload).not.toHaveBeenCalled();
  });
});

describe('uploadPlatformImage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the uploaded URL for the article image field', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(
      JSON.stringify({ data: { url: 'https://storage.example/cover.png' } }),
      { status: 201, headers: { 'content-type': 'application/json' } },
    ));

    await expect(uploadPlatformImage(new File(['image'], 'cover.png', { type: 'image/png' })))
      .resolves.toBe('https://storage.example/cover.png');
  });

  it('shows clear validation errors for oversized and non-image files', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await expect(uploadPlatformImage(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' })))
      .rejects.toThrow('5 ميغابايت');
    await expect(uploadPlatformImage(new File(['text'], 'notes.txt', { type: 'text/plain' })))
      .rejects.toThrow('صيغة الصورة غير مدعومة');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
