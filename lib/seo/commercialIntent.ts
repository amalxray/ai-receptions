const COMMERCIAL_INTENT_TERMS = [
  'استقبال ذكي',
  'نظام استقبال',
  'نظام إدارة',
  'برنامج إدارة',
  'أتمتتها',
  'dentairec',
  'ai receptionist',
  'clinic management',
];

export function isCommercialIntentArticle(article: {
  title?: unknown;
  tags?: unknown;
}): boolean {
  const tags = Array.isArray(article.tags)
    ? article.tags.filter((tag): tag is string => typeof tag === 'string').join(' ')
    : typeof article.tags === 'string'
      ? article.tags
      : '';
  const content = `${typeof article.title === 'string' ? article.title : ''} ${tags}`.toLocaleLowerCase();
  return COMMERCIAL_INTENT_TERMS.some((term) => content.includes(term.toLocaleLowerCase()));
}
