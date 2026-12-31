export function buildPublicReviewUrl(
  canonicalUrl: string | null,
  clinicSlug: string,
  subdomainReady: boolean,
  currentOrigin: string,
): string {
  const baseUrl = canonicalUrl?.startsWith('https://') ? canonicalUrl : currentOrigin;
  const path = subdomainReady ? '/reviews' : `/${encodeURIComponent(clinicSlug)}/reviews`;
  return new URL(path, baseUrl).toString();
}
export function buildReviewRequestMessage(
  clinicName: string | null | undefined,
  publicReviewUrl: string,
  googleReviewUrl?: string | null,
): string {
  const name = clinicName?.trim().replace(/[\r\n]+/g, ' ') || 'منشأتنا';
  const googleLink = googleReviewUrl ? `\n\nتقييم Google:\n${googleReviewUrl}` : '';

  return `نرجو منكم تقييم خدمتنا في ${name} ⭐

رأيكم يهمّنا ويساعدنا على تطوير خدماتنا. تفضّلوا بتقييمنا عبر الرابط:

${publicReviewUrl}${googleLink}

شكرًا لثقتكم بخدماتنا 💙`;
}