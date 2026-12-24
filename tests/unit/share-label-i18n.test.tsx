import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SOCIAL_SHARE_SETTINGS } from '@/lib/services/socialShareSettings';
import en from '@/messages/en.json';
import ShareButtons from '@/components/ask/ShareButtons';
import SocialShareBar from '@/components/clinic/SocialShareBar';

function renderInEnglishIntl(element: React.ReactNode) {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: 'en', timeZone: 'UTC', messages: en },
      element
    )
  );
}

describe('English public share labels', () => {
  it('localizes the clinic share tooltip and public share button', () => {
    const clinicShare = renderInEnglishIntl(
      createElement(SocialShareBar, {
        clinicSlug: 'riyadh-clinic',
        clinicName: 'Riyadh Clinic',
        settings: DEFAULT_SOCIAL_SHARE_SETTINGS,
      })
    );
    const publicShare = renderInEnglishIntl(
      createElement(ShareButtons, {
        url: '/ask',
        title: 'Find a nearby dentist',
      })
    );

    expect(clinicShare).toContain('title="Share"');
    expect(clinicShare).toContain('aria-label="Share this clinic page"');
    expect(publicShare).toContain('📤 Share');
    expect(clinicShare).not.toContain('مشاركة');
    expect(publicShare).not.toContain('مشاركة');
  });
});
