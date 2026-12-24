import type { Metadata } from 'next';
import Link from 'next/link';
import ShareButtons from '@/components/ask/ShareButtons';
import ArticleContentProse from '@/components/ask/ArticleContentProse';
import CommercialArticleCta from '@/components/ask/CommercialArticleCta';
import PatientArticleCta from '@/components/ask/PatientArticleCta';
import { notFound } from 'next/navigation';
import { getPublishedArticle, incrementArticleViews } from '@/lib/services/askContent';
import { getAppBaseUrl } from '@/lib/communications/links';
import { isCommercialIntentArticle } from '@/lib/seo/commercialIntent';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const BASE = getAppBaseUrl();

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const article = (await getPublishedArticle(params.slug)) as Record<string, unknown> | null;
  if (!article) return { title: 'المقال غير موجود', robots: { index: false, follow: false } };
  const img = String(article.featured_image_url ?? '') || ((article.featured_image as { image_url?: string } | null)?.image_url ?? null);
  const title = String(article.seo_title ?? article.title);
  const description = String(article.seo_description ?? article.excerpt ?? '').slice(0, 160) || undefined;
  return {
    title: `${title} | سنّي`,
    description,
    keywords: (article.tags as string[] | null) ?? undefined,
    openGraph: { title, description, images: img ? [img, '/og/article-default.png'] : ['/og/article-default.png'], type: 'article', locale: 'ar_PS', siteName: 'سنّي' },
    twitter: { card: 'summary_large_image', title, description, images: [img, '/ask/api/og?title=' + encodeURIComponent(title) + '&type=article'].filter(Boolean) as string[] },
    alternates: { canonical: `${BASE}/ask/article/${encodeURIComponent(params.slug)}` },
  };
}

export default async function AskArticlePage({ params }: { params: { slug: string } }) {
  const article = (await getPublishedArticle(params.slug)) as Record<string, unknown> | null;
  if (!article) notFound();
  await incrementArticleViews(String(article.id));

  const img = String(article.featured_image_url ?? '') || ((article.featured_image as { image_url?: string } | null)?.image_url ?? null);
  const commercialIntent = isCommercialIntentArticle({ title: article.title, tags: article.tags });
  const faqItems = Array.isArray(article.faq)
    ? (article.faq as Array<Record<string, unknown>>).filter(
        (item) => item && typeof item.question === 'string' && typeof item.answer === 'string',
      )
    : [];

  return (
    <main className="mx-auto min-h-screen max-w-3xl bg-slate-950 px-4 py-12 text-slate-100" dir="rtl">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'Article',
            headline: String(article.title),
            description: article.seo_description ?? article.excerpt ?? undefined,
            image: img ?? undefined,
            author: { '@type': 'Organization', name: 'Dentairec', url: BASE },
            publisher: { '@type': 'Organization', name: 'Dentairec', url: BASE, logo: { '@type': 'ImageObject', url: `${BASE}/icons/icon-192.png` } },
            datePublished: article.published_at ?? undefined,
            dateModified: article.updated_at ?? article.published_at ?? undefined,
          }),
        }}
      />
      {faqItems.length > 0 && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'FAQPage',
              mainEntity: faqItems.map((item) => ({
                '@type': 'Question',
                name: String(item.question),
                acceptedAnswer: { '@type': 'Answer', text: String(item.answer) },
              })),
            }),
          }}
        />
      )}
      <Link href="/ask/articles" className="text-sm text-cyan-400">← كل المقالات</Link>
      <h1 className="mt-4 text-3xl font-black">{String(article.title)}</h1>
      <p className="mt-2 text-xs text-slate-500">
        {String(article.category ?? 'عام')} · {String(article.published_at ?? '').slice(0, 10)} · {Number(article.view_count ?? 0)} مشاهدة
      </p>
      {img && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={img} alt={String(article.title)} className="mt-6 w-full rounded-2xl object-cover" />
      )}
      {article.excerpt ? <p className="mt-6 text-lg text-slate-300">{String(article.excerpt)}</p> : null}
      <ArticleContentProse
        html={String(article.content)}
        className="prose prose-invert mt-6 leading-8 [&_h1]:mt-8 [&_h1]:text-2xl [&_h1]:font-bold [&_h2]:mt-6 [&_h2]:text-xl [&_h2]:font-bold [&_img]:cursor-zoom-in [&_img]:rounded-xl [&_li]:mr-4 [&_ol]:list-decimal [&_p]:mb-4 [&_ul]:list-disc"
      />
      {faqItems.length > 0 && (
        <section className="mt-10 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-xl font-bold text-slate-100">أسئلة شائعة</h2>
          <div className="mt-4 space-y-4">
            {faqItems.map((item, index) => (
              <div key={index}>
                <h3 className="font-bold text-cyan-300">{String(item.question)}</h3>
                <p className="mt-1 text-slate-300 leading-7">{String(item.answer)}</p>
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="mt-8"><ShareButtons url={`/ask/article/${params.slug}`} title={`${String(article.title)} | سنّي`} /></div>
      {commercialIntent ? (
        <CommercialArticleCta articleSlug={params.slug} />
      ) : (
        <PatientArticleCta articleSlug={params.slug} />
      )}
      <p className="mt-6 text-sm"><Link href="/ask" className="text-cyan-400">💬 استشارة ذكية جديدة</Link></p>
    </main>
  );
}