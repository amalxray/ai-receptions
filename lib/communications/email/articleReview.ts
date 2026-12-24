import { getAppBaseUrl } from '@/lib/communications/links';
import { getEmailProvider, type EmailProvider } from './provider';

export type ArticleReviewEmailInput = {
  to: string;
  title: string;
  slug: string;
};

function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };
  return value.replace(/[&<>"']/g, (character) => entities[character] ?? character);
}

export async function sendArticleReviewEmail(
  input: ArticleReviewEmailInput,
  provider: EmailProvider = getEmailProvider(),
): Promise<{ id: string | null }> {
  const to = input.to.trim();
  if (!to) throw new Error('Article review notification recipient is missing');
  if (provider.name === 'noop') throw new Error('EMAIL_PROVIDER_NOT_CONFIGURED');

  const articleUrl = new URL('/admin/articles', getAppBaseUrl()).toString();
  const title = escapeHtml(input.title);
  const subject = `مقال جديد بانتظار المراجعة: ${input.title}`;
  const text = [
    'تم توليد مقال جديد وحفظه قيد المراجعة. لم يتم نشره.',
    `العنوان: ${input.title}`,
    `المعرّف: ${input.slug}`,
    `مراجعة المقال: ${articleUrl}`,
  ].join('\n');
  const html = [
    '<p>تم توليد مقال جديد وحفظه <strong>قيد المراجعة</strong>. لم يتم نشره.</p>',
    `<p><strong>العنوان:</strong> ${title}</p>`,
    `<p><strong>المعرّف:</strong> ${escapeHtml(input.slug)}</p>`,
    `<p><a href="${escapeHtml(articleUrl)}">مراجعة المقال</a></p>`,
  ].join('');

  return provider.send({ to, subject, text, html });
}
