import sanitizeHtml from 'sanitize-html';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { generateStructuredBlogArticle } from '@/lib/services/marketing/marketing-agent';

export type ArticleGenerationInput = {
  topic: string;
  keywords?: string[];
  targetAudience?: string;
  destination: 'platform';
};

export type ArticleDraft = {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  category: string;
  tags: string[];
  featured_image_url?: string;
  seo_title?: string;
  seo_description?: string;
  status: 'pending_review';
};

const ARTICLE_HTML_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'a',
    'blockquote',
    'br',
    'em',
    'h2',
    'h3',
    'li',
    'ol',
    'p',
    'strong',
    'u',
    'ul',
  ],
  allowedAttributes: {
    a: ['href', 'title'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  disallowedTagsMode: 'discard',
};

function slugFromTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100)
    .replace(/-+$/g, '');
  return slug || 'article';
}

async function uniqueSlug(title: string): Promise<string> {
  const baseSlug = slugFromTitle(title);
  for (let suffix = 1; suffix <= 100; suffix += 1) {
    const candidate = suffix === 1 ? baseSlug : `${baseSlug}-${suffix}`;
    const { data, error } = await supabaseAdmin
      .from('platform_articles')
      .select('id')
      .eq('slug', candidate)
      .maybeSingle();
    if (error) throw new Error(`Failed to check article slug: ${error.message}`);
    if (!data) return candidate;
  }
  throw new Error('Could not generate a unique article slug');
}

export async function generateArticleDraft(input: ArticleGenerationInput): Promise<ArticleDraft> {
  if (input.destination !== 'platform') {
    throw new Error('Unsupported article destination');
  }

  const topic = input.topic.trim();
  if (!topic) throw new Error('topic must not be empty');
  const keywords = (input.keywords ?? []).map((keyword) => keyword.trim()).filter(Boolean);

  const generated = await generateStructuredBlogArticle({
    topic,
    keywords,
    targetAudience: input.targetAudience?.trim() || undefined,
  });
  const content = sanitizeHtml(generated.content, ARTICLE_HTML_OPTIONS).trim();
  if (!content) throw new Error('The generated article contains no safe HTML content');

  return {
    ...generated,
    slug: await uniqueSlug(generated.title),
    content,
    status: 'pending_review',
  };
}
