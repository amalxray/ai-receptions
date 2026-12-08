import sanitizeHtml from 'sanitize-html';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { generateStructuredBlogArticle } from '@/lib/services/marketing/marketing-agent';

export type ArticleGenerationInput = {
  topic: string;
  keywords?: string[];
  targetAudience?: string;
  category?: string;
  slug?: string;
  providerId?: 'groq';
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
    if (await isSlugAvailable(candidate)) return candidate;
  }
  throw new Error('Could not generate a unique article slug');
}

async function isSlugAvailable(slug: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('platform_articles')
    .select('id')
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw new Error(`Failed to check article slug: ${error.message}`);
  return !data;
}

function validateArticleContent(content: string): void {
  const text = content
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .trim();
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const sectionCount = (content.match(/<h2(?:\s|>)/gi) ?? []).length;

  if (wordCount < 800 || wordCount > 1200) {
    throw new Error(`Generated article must contain 800-1200 words; received ${wordCount}`);
  }
  if (sectionCount < 5 || sectionCount > 7) {
    throw new Error(`Generated article must contain 4-6 sections and a FAQ; received ${sectionCount} H2 headings`);
  }
  if (!/الأسئلة الشائعة|أسئلة شائعة|\bFAQ\b/i.test(text)) {
    throw new Error('Generated article is missing its FAQ section');
  }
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
    providerId: input.providerId,
  });
  let content = sanitizeHtml(generated.content, ARTICLE_HTML_OPTIONS).trim();
  if (!content) throw new Error('The generated article contains no safe HTML content');
  const medicalDisclaimer = 'هذا المحتوى توعوي ولا يغني عن استشارة طبيب الأسنان';
  if (!content.includes(medicalDisclaimer)) content = `${content}<p>${medicalDisclaimer}</p>`;
  validateArticleContent(content);

  const requestedSlug = input.slug?.trim();
  if (requestedSlug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(requestedSlug)) {
    throw new Error('The requested article slug is invalid');
  }
  const slug = requestedSlug ?? await uniqueSlug(generated.title);
  if (requestedSlug && !(await isSlugAvailable(requestedSlug))) {
    throw new Error(`The requested article slug is already in use: ${requestedSlug}`);
  }

  return {
    ...generated,
    category: input.category?.trim() || generated.category,
    slug,
    content,
    status: 'pending_review',
  };
}
