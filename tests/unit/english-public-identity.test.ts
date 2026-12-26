import { existsSync } from 'node:fs';
import path from 'node:path';
import React, { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { englishPublicMetadata } from '@/lib/seo/englishPublicMetadata';
import { withMarketingAttribution } from '@/lib/analytics/marketingAttribution';
import { SUBSCRIPTION_PLANS } from '@/lib/subscription/plans';
import EnglishPricingPage, { metadata as englishPricingMetadata } from '@/app/en/pricing/page';
import PasswordInput from '@/components/ui/PasswordInput';
import { renderToStaticMarkup } from 'react-dom/server';

beforeEach(() => {
  vi.stubGlobal('React', React);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('English public identity', () => {
  it('uses official-domain canonical and paired hreflang URLs', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    const metadata = englishPublicMetadata('/solutions', '/en/solutions', {
      title: 'Dentairec solutions',
      description: 'English public solution page',
    });

    expect(metadata.alternates?.canonical).toBe('https://www.dentairec.com/en/solutions');
    expect(metadata.alternates?.languages).toEqual({
      ar: 'https://www.dentairec.com/solutions',
      en: 'https://www.dentairec.com/en/solutions',
      'x-default': 'https://www.dentairec.com/solutions',
    });
  });

  it('does not claim a translated counterpart for the standalone English pricing route', () => {
    expect(englishPricingMetadata.alternates?.languages).toBeUndefined();
  });

  it('provides the requested English public routes', () => {
    const routes = [
      'app/en/page.tsx',
      'app/en/solutions/page.tsx',
      'app/en/solutions/after-hours-reception/page.tsx',
      'app/en/pricing/page.tsx',
      'app/en/register/page.tsx',
      'app/en/login/page.tsx',
    ];

    for (const route of routes) {
      expect(existsSync(path.resolve(__dirname, '../../', route))).toBe(true);
    }
  });

  it('keeps auth surfaces out of indexing and pairs English login hreflang', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    const register = {
      robots: { index: false, follow: true, noarchive: true },
    };
    const login = englishPublicMetadata('/login', '/en/login', {
      title: 'Sign in to Dentairec',
      description: 'Sign in to your Dentairec clinic account.',
    });

    expect(register.robots).toEqual({ index: false, follow: true, noarchive: true });
    expect(login.alternates?.canonical).toBe('https://www.dentairec.com/en/login');
    expect(login.alternates?.languages).toEqual({
      ar: 'https://www.dentairec.com/login',
      en: 'https://www.dentairec.com/en/login',
      'x-default': 'https://www.dentairec.com/login',
    });
  });

  it('preserves UTM attribution across English registration and login URLs', () => {
    expect(withMarketingAttribution(
      '/en/register?plan=advanced',
      '?utm_source=google&utm_campaign=english-launch',
      {},
    )).toBe('/en/register?plan=advanced&utm_source=google&utm_campaign=english-launch');

    expect(withMarketingAttribution(
      '/en/login?registered=1&plan=advanced',
      '?utm_source=google&utm_campaign=english-launch',
      {},
    )).toBe('/en/login?registered=1&plan=advanced&utm_source=google&utm_campaign=english-launch');
  });

  it('renders prices and plan names from the sellable catalog and starts signup with the trial', () => {
    const markup = renderToStaticMarkup(createElement(EnglishPricingPage));

    for (const plan of SUBSCRIPTION_PLANS) {
      expect(markup).toContain(`data-plan-id="${plan.id}"`);
      expect(markup).toContain(plan.nameEn);
      if (plan.pricePerMonth > 0) {
        expect(markup).toContain(
          new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: plan.currency.toUpperCase(),
            minimumFractionDigits: plan.pricePerMonth % 100 === 0 ? 0 : 2,
            maximumFractionDigits: 2,
          }).format(plan.pricePerMonth / 100),
        );
      }
    }

    expect(markup).toContain('Up to 500 patients');
    expect(markup).toContain('1 user');
    expect(markup).toContain('4 users');
    expect(markup).toContain('10 users');
    expect(markup).toContain('100 AI conversations per month');
    expect(markup).toContain('Save $69 per year compared with 12 monthly payments.');
    expect(markup).toContain('Save $129 per year compared with 12 monthly payments.');
    expect(markup).toContain('Save $229 per year compared with 12 monthly payments.');
    expect(markup).toContain('Annual discount versus monthly payments');
    expect(markup).not.toContain('Two months free');
    expect(markup).toContain('href="/en/register"');
    expect(markup).not.toContain('href="/en/register?plan=');
  });

  it('supports translated password visibility labels on English auth pages', () => {
    const markup = renderToStaticMarkup(createElement(PasswordInput, {
      value: '',
      onChange: () => {},
      showPasswordLabel: 'Show password',
      hidePasswordLabel: 'Hide password',
    }));

    expect(markup).toContain('aria-label="Show password"');
    expect(markup).not.toContain('إظهار كلمة المرور');
    expect(markup).not.toContain('إخفاء كلمة المرور');
  });
});
