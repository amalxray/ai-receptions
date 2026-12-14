import {
  createDefaultImagingMedia,
  IMAGING_MEDIA_SPECS,
  type ImagingMediaKey,
  type LandingPageMedia,
} from '@/lib/landing/imaging-media';
import { supabaseAdmin } from '@/lib/supabase/admin';

export async function getLandingPageMedia(): Promise<Record<ImagingMediaKey, LandingPageMedia>> {
  const { data, error } = await supabaseAdmin
    .from('landing_page_media')
    .select('section_key,image_url,alt_text,is_active')
    .in('section_key', IMAGING_MEDIA_SPECS.map((item) => item.section_key));

  if (error) throw new Error(error.message);

  const result = createDefaultImagingMedia();
  for (const row of data ?? []) {
    const key = row.section_key as ImagingMediaKey;
    if (!(key in result)) continue;
    result[key] = {
      section_key: key,
      image_url: row.image_url,
      alt_text: row.alt_text || result[key].alt_text,
      is_active: row.is_active ?? true,
    };
  }
  return result;
}
