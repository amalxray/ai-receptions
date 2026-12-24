import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { loadEnvConfig } from '@next/env';
import { createClient } from '@supabase/supabase-js';
import puppeteer from 'puppeteer-core';
import { extractVideoCover } from '../lib/media/extractVideoCover';

const clinicId = process.argv[2];
const confirmed = process.argv.includes('--confirm');
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bucket = 'clinic-public-media';

if (!clinicId || !uuidPattern.test(clinicId) || !confirmed) {
  throw new Error('Usage: vite-node scripts/backfill-clinic-video-covers.ts <clinic-uuid> --confirm');
}

loadEnvConfig(process.cwd());

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const browserPaths = [
  process.env.CHROME_PATH,
  path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
  path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft Edge\\Application\\msedge.exe'),
].filter((value): value is string => Boolean(value));
const executablePath = browserPaths.find(existsSync);
if (!executablePath) throw new Error('Set CHROME_PATH to a local Chrome or Edge executable.');

async function main() {
  const { data: videos, error: queryError } = await supabase
    .from('clinic_public_media')
    .select('id, public_url')
    .eq('clinic_id', clinicId)
    .eq('media_type', 'video')
    .is('cover_url', null)
    .order('display_order', { ascending: true });

  if (queryError) throw new Error(`Could not query missing video covers: ${queryError.message}`);
  if (!videos?.length) {
    console.log('No clinic videos are missing covers.');
    return;
  }

  const expectedOrigin = new URL(supabaseUrl).origin;
  const expectedPathPrefix =
    `/storage/v1/object/public/${bucket}/clinic/${clinicId}/public-media/`;
  const browser = await puppeteer.launch({ headless: true, executablePath });
  let failures = 0;

  try {
    const page = await browser.newPage();
    for (const video of videos) {
      let storagePath: string | null = null;
      try {
        const videoUrl = new URL(video.public_url);
        if (videoUrl.origin !== expectedOrigin || !videoUrl.pathname.startsWith(expectedPathPrefix)) {
          throw new Error('Video URL is outside this clinic storage path.');
        }

        const coverData = await page.evaluate(
          async ({ url, extractorSource }) => {
            const response = await fetch(url);
            if (!response.ok) throw new Error(`Video download failed (${response.status}).`);
            const extractor = new Function(`return (${extractorSource})`)() as (blob: Blob) => Promise<File>;
            const cover = await extractor(await response.blob());
            const bytes = new Uint8Array(await cover.arrayBuffer());
            let binary = '';
            for (let index = 0; index < bytes.length; index += 1) {
              binary += String.fromCharCode(bytes[index]);
            }
            return { base64: btoa(binary), type: cover.type };
          },
          { url: video.public_url, extractorSource: extractVideoCover.toString() }
        );

        if (coverData.type !== 'image/jpeg') throw new Error('Extractor did not return a JPEG image.');
        const coverBytes = Buffer.from(coverData.base64, 'base64');
        storagePath = `clinic/${clinicId}/public-media/${randomUUID()}.jpg`;
        const { error: uploadError } = await supabase.storage.from(bucket).upload(storagePath, coverBytes, {
          contentType: 'image/jpeg',
          cacheControl: '31536000',
          upsert: false,
        });
        if (uploadError) throw new Error(`Cover upload failed: ${uploadError.message}`);

        const coverUrl = supabase.storage.from(bucket).getPublicUrl(storagePath).data.publicUrl;
        const { data: updated, error: updateError } = await supabase
          .from('clinic_public_media')
          .update({ cover_url: coverUrl })
          .eq('clinic_id', clinicId)
          .eq('id', video.id)
          .eq('media_type', 'video')
          .is('cover_url', null)
          .select('id')
          .maybeSingle();

        if (updateError) throw new Error(`Could not save cover URL: ${updateError.message}`);
        if (!updated) {
          await supabase.storage.from(bucket).remove([storagePath]);
          storagePath = null;
          console.log(`${video.id}: skipped because another update already set a cover.`);
          continue;
        }

        console.log(`${video.id}: cover generated and saved.`);
      } catch (error) {
        failures += 1;
        if (storagePath) {
          const { error: cleanupError } = await supabase.storage.from(bucket).remove([storagePath]);
          if (cleanupError) {
            console.error(`${video.id}: failed to clean up uploaded cover: ${cleanupError.message}`);
          }
        }
        console.error(`${video.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  } finally {
    await browser.close();
  }

  if (failures > 0) throw new Error(`Backfill finished with ${failures} failed video(s).`);
}

void main();
