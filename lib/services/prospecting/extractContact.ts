import * as cheerio from 'cheerio';

export type DeterministicContact = {
  phones: string[];
  emails: string[];
  jsonLd: unknown[];
};

const PHONE_PATTERN = /(?:\+|00)?\d[\d\s().-]{5,}\d/g;
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

function unique(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function normalizePhone(value: string): string {
  return value
    .replace(/^tel:/i, '')
    .split(/[;,?]/, 1)[0]
    .trim()
    .replace(/\s+/g, ' ');
}

export function extractDeterministic(html: string): DeterministicContact {
  const $ = cheerio.load(html);
  const phones: string[] = [];
  const emails: string[] = [];
  const jsonLd: unknown[] = [];

  $('a[href^="tel:"]').each((_index, element) => {
    phones.push(normalizePhone($(element).attr('href') ?? ''));
  });
  $('a[href^="mailto:"]').each((_index, element) => {
    const email = ($(element).attr('href') ?? '').replace(/^mailto:/i, '').split(/[?,;]/, 1)[0];
    emails.push(email.trim());
  });
  $('script[type="application/ld+json"]').each((_index, element) => {
    const content = $(element).text();
    try {
      jsonLd.push(JSON.parse(content));
    } catch {
      return;
    }
  });

  const textNodes = $('body')
    .find('*')
    .contents()
    .filter((_index, node) => node.type === 'text')
    .map((_index, node) => $(node).text())
    .get();
  const visibleText = textNodes.join(' ') || $('body').text();
  phones.push(...(visibleText.match(PHONE_PATTERN) ?? []).map(normalizePhone));
  emails.push(...(visibleText.match(EMAIL_PATTERN) ?? []));

  return {
    phones: unique(phones),
    emails: unique(emails),
    jsonLd,
  };
}
