import { describe, expect, it } from 'vitest';
import {
  canUploadImagingImage,
  createDefaultImagingMedia,
  IMAGING_IMAGE_MAX_BYTES,
  IMAGING_MEDIA_SPECS,
} from '@/lib/landing/imaging-media';

describe('imaging page media defaults', () => {
  it('includes an editable media slot for every patient preview tab', () => {
    const keys = IMAGING_MEDIA_SPECS.map((item) => item.section_key);

    expect(keys).toEqual(expect.arrayContaining([
      'imaging_tab_overview',
      'imaging_tab_panorama',
      'imaging_tab_cbct',
      'imaging_tab_report',
      'imaging_tab_treatment',
    ]));
  });

  it('provides an active placeholder entry for every editable media slot', () => {
    const defaults = createDefaultImagingMedia();

    expect(Object.keys(defaults).sort()).toEqual(
      IMAGING_MEDIA_SPECS.map((item) => item.section_key).sort(),
    );
    for (const spec of IMAGING_MEDIA_SPECS) {
      expect(defaults[spec.section_key]).toMatchObject({
        section_key: spec.section_key,
        image_url: null,
        alt_text: spec.alt_text,
        is_active: true,
      });
    }
  });
});

describe('imaging media upload validation', () => {
  it.each(['image/avif', 'image/jpeg', 'image/png', 'image/webp'])(
    'accepts supported type %s below the size limit',
    (mimeType) => {
      expect(canUploadImagingImage(mimeType, IMAGING_IMAGE_MAX_BYTES - 1)).toBe(true);
    },
  );

  it('rejects unsupported types, empty files, and files at or above 2 MiB', () => {
    expect(canUploadImagingImage('image/gif', 100)).toBe(false);
    expect(canUploadImagingImage('image/png', 0)).toBe(false);
    expect(canUploadImagingImage('image/png', IMAGING_IMAGE_MAX_BYTES)).toBe(false);
  });
});
