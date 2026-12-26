export function buildHreflangLinks(canonicalUrl: string): Record<string, string> {
  return {
    ar: canonicalUrl,
    'x-default': canonicalUrl,
  };
}

export function buildBilingualHreflangLinks(
  arabicUrl: string,
  englishUrl: string,
): Record<string, string> {
  return {
    ar: arabicUrl,
    en: englishUrl,
    'x-default': arabicUrl,
  };
}
