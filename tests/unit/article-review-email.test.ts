import { describe, expect, it, vi } from 'vitest';
import { sendArticleReviewEmail } from '@/lib/communications/email/articleReview';

vi.mock('@/lib/communications/links', () => ({
  getAppBaseUrl: () => 'https://www.dentairec.com',
}));

describe('sendArticleReviewEmail', () => {
  it('sends a review-only message with escaped article content', async () => {
    const provider = {
      name: 'resend',
      send: vi.fn().mockResolvedValue({ id: 'email-1' }),
    };

    await expect(sendArticleReviewEmail({
      to: 'owner@example.test',
      title: '<script>title</script>',
      slug: 'article-review',
    }, provider)).resolves.toEqual({ id: 'email-1' });

    expect(provider.send).toHaveBeenCalledWith(expect.objectContaining({
      to: 'owner@example.test',
      subject: 'مقال جديد بانتظار المراجعة: <script>title</script>',
      html: expect.stringContaining('&lt;script&gt;title&lt;/script&gt;'),
    }));
    expect(provider.send.mock.calls[0][0].text).toContain('لم يتم نشره');
  });

  it('refuses to report delivery through the noop email provider', async () => {
    await expect(sendArticleReviewEmail({
      to: 'owner@example.test',
      title: 'مقال',
      slug: 'article-review',
    }, {
      name: 'noop',
      send: vi.fn(),
    })).rejects.toThrow('EMAIL_PROVIDER_NOT_CONFIGURED');
  });
});
