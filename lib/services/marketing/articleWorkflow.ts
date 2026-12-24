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
  model?: string;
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

const MIN_ARTICLE_WORDS = 800;
const MAX_GENERATION_ATTEMPTS = 3;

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

function articleWordCount(content: string): number {
  const text = content
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .trim();
  return text.split(/\s+/).filter(Boolean).length;
}

function validateArticleContent(content: string): void {
  const text = content
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .trim();
  const wordCount = articleWordCount(content);
  const sectionCount = (content.match(/<h2(?:\s|>)/gi) ?? []).length;

  if (wordCount < MIN_ARTICLE_WORDS || wordCount > 1200) {
    throw new Error(`Generated article must contain 800-1200 words; received ${wordCount}`);
  }
  if (sectionCount < 4 || sectionCount > 10) {
    throw new Error(`Generated article must contain 4-10 H2 headings and a FAQ; received ${sectionCount} H2 headings`);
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

  const medicalDisclaimer = 'هذا المحتوى توعوي ولا يغني عن استشارة طبيب الأسنان';
  let generated: Awaited<ReturnType<typeof generateStructuredBlogArticle>> | undefined;
  let content = '';
  let wordCount = 0;

  for (let attempt = 1; attempt <= MAX_GENERATION_ATTEMPTS; attempt += 1) {
    generated = await generateStructuredBlogArticle({
      topic,
      keywords,
      targetAudience: input.targetAudience?.trim() || undefined,
      providerId: input.providerId,
      ...(input.model ? { model: input.model } : {}),
      ...(attempt > 1
        ? {
          retryInstruction: `المحاولة السابقة احتوت ${wordCount} كلمة فقط. أعد كتابة المقال كاملاً من البداية، ولا تختصر. اكتب 1000-1200 كلمة عربية فعلية، واجعل كل قسم رئيسي مكوّناً من 3-4 فقرات على الأقل، مع مقدمة مفصلة و4-6 أقسام وقسم أسئلة شائعة وخاتمة، ولا تتجاوز 8 عناوين h2 إجمالاً.`,
        }
        : {}),
    });
    content = sanitizeHtml(generated.content, ARTICLE_HTML_OPTIONS).trim();
    if (!content) throw new Error('The generated article contains no safe HTML content');
    if (!content.includes(medicalDisclaimer)) content = `${content}<p>${medicalDisclaimer}</p>`;
    wordCount = articleWordCount(content);

    if (wordCount >= MIN_ARTICLE_WORDS) break;
    if (attempt === MAX_GENERATION_ATTEMPTS) {
      throw new Error(`Generated article must contain 800-1200 words; received ${wordCount} after ${MAX_GENERATION_ATTEMPTS} attempts`);
    }
  }
  if (!generated) throw new Error('Article generation returned no result');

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
