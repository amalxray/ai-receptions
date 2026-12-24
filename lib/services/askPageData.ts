/** Server data loader for the public /ask page (settings + content). */
import { supabaseAdmin } from '@/lib/supabase/admin';
import { clinicSpaceUrl } from '@/lib/vercel/domains';
import { resolveTenantPublicUrls } from '@/lib/vercel/tenantLinks';
import { filterEligibleAskClinics } from '@/lib/services/askClinicDirectory';
import { getActivitySpaceEntries } from '@/lib/services/activityPublicSpace';
import { readPublicProfileLogo } from '@/lib/services/askClinicPresentation';
import { localStorageImageUrl } from '@/lib/media/localStorageImages';

export async function getAskPageData() {
  const [settingsRes, tipsRes, articlesRes, storiesRes, faqRes, clinicsRes, galleryRes, clinicsCount, patientsCount, citiesCount, eligibleSpaces] = await Promise.all([
    supabaseAdmin.from('platform_ask_settings').select('key, value'),
    supabaseAdmin.from('platform_tips').select('id, title, content, icon, category').eq('is_active', true).order('sort_order').limit(6),
    supabaseAdmin.from('platform_articles').select('id, title, slug, excerpt, category, published_at, featured_image_url, featured_image:featured_image_id(image_url)').eq('status', 'published').order('published_at', { ascending: false }).limit(6),
    supabaseAdmin.from('platform_stories').select('id, patient_name, patient_age, patient_city, content, outcome, image_url, before_image_url, after_image_url, doctor_name, specialty, rating').eq('is_active', true).order('sort_order').limit(12),
    supabaseAdmin.from('platform_faq').select('id, question, answer').eq('is_active', true).order('sort_order').limit(20),
    supabaseAdmin.from('clinics').select('id, name, slug, city, address_detail, activity_type, latitude, longitude, google_maps_url, settings').is('deleted_at', null).order('slug', { ascending: true }).limit(100),
    supabaseAdmin.from('platform_gallery').select('id, title, image_url').eq('scope', 'ask_page').eq('is_active', true).order('sort_order').limit(12),
    supabaseAdmin.from('clinics').select('*', { count: 'exact', head: true }).is('deleted_at', null),
    supabaseAdmin.from('patients').select('*', { count: 'exact', head: true }).is('deleted_at', null),
    supabaseAdmin.from('platform_cities').select('*', { count: 'exact', head: true }).eq('is_active', true),
    getActivitySpaceEntries(),
  ]);
  const settings: Record<string, unknown> = {};
  for (const row of settingsRes.data ?? []) settings[row.key] = row.value;
  // Every partner card links to its canonical tenant subdomain (Phase E): built
  // here, on the server, so the client never has to know the domain shape.
  // Pin the real imaging center ahead of demo/other tenants; the database query
  // is bounded and deterministic, and the client still receives the same row id.
  const eligibleSlugs = new Set(eligibleSpaces.map((space) => space.slug));
  const clinics = filterEligibleAskClinics(clinicsRes.data ?? [], eligibleSlugs);
  // Every partner card links to a URL that is reachable RIGHT NOW (P1): the
  // canonical tenant subdomain when its host is registered on the Vercel
  // project, otherwise the compatibility page `/c/{slug}`. ONE Vercel listing
  // answers all cards, so the page never fans out per clinic.
  const clinicUrls = await resolveTenantPublicUrls(clinics.map((row) => row.slug));
  const clinicsWithLinks = clinics.map((row) => ({
    ...row,
    logo: localStorageImageUrl(readPublicProfileLogo(row.settings)),
    booking_url: clinicUrls.get(row.slug) ?? clinicSpaceUrl(row.slug),
  }));
  const articles = (articlesRes.data ?? []).map((article) => ({
    ...article,
    featured_image_url: localStorageImageUrl(article.featured_image_url),
    featured_image: Array.isArray(article.featured_image)
      ? article.featured_image.map((image) => ({
          ...image,
          image_url: localStorageImageUrl(image.image_url) ?? image.image_url,
        }))
      : article.featured_image,
  }));
  return {
    settings,
    tips: tipsRes.data ?? [],
    articles,
    stories: storiesRes.data ?? [],
    faq: faqRes.data ?? [],
    clinics: clinicsWithLinks,
    gallery: (galleryRes.data ?? []).map((item) => ({
      ...item,
      image_url: localStorageImageUrl(item.image_url) ?? item.image_url,
    })),
    stats: {
      clinics_count: clinicsCount.count ?? 0,
      patients_count: patientsCount.count ?? 0,
      cities_count: citiesCount.count ?? 0,
    },
  };
}
