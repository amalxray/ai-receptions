import { type LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Agent as HttpAgent } from 'node:http';
import { Agent as HttpsAgent } from 'node:https';
import * as cheerio from 'cheerio';
import fetch from 'node-fetch';

const FETCH_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 1_000_000;
const MAX_REDIRECTS = 3;
const IPV4_BLOCKED_CIDRS = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '240.0.0.0/4',
];

function ipv4ToBytes(address: string): number[] | null {
  if (isIP(address) !== 4) return null;
  return address.split('.').map(Number);
}

function ipv6ToBytes(address: string): number[] | null {
  let normalized = address.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!normalized) return null;

  if (normalized.includes('.')) {
    const lastColon = normalized.lastIndexOf(':');
    const ipv4 = ipv4ToBytes(normalized.slice(lastColon + 1));
    if (!ipv4) return null;
    const firstGroup = ((ipv4[0] << 8) | ipv4[1]).toString(16);
    const secondGroup = ((ipv4[2] << 8) | ipv4[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon)}:${firstGroup}:${secondGroup}`;
  }

  const sections = normalized.split('::');
  if (sections.length > 2) return null;
  const left = sections[0] ? sections[0].split(':') : [];
  const right = sections.length === 2 && sections[1] ? sections[1].split(':') : [];
  const missingGroups = 8 - left.length - right.length;
  if (missingGroups < (sections.length === 2 ? 1 : 0)) return null;

  const groups = [
    ...left,
    ...Array(missingGroups).fill('0'),
    ...right,
  ];
  if (groups.length !== 8 || groups.some((group) => !/^[\da-f]{1,4}$/i.test(group))) return null;
  return groups.flatMap((group) => {
    const value = Number.parseInt(group, 16);
    return [(value >> 8) & 0xff, value & 0xff];
  });
}

function inCidr(address: number[], base: number[], prefixLength: number): boolean {
  const fullBytes = Math.floor(prefixLength / 8);
  for (let index = 0; index < fullBytes; index += 1) {
    if (address[index] !== base[index]) return false;
  }
  const remainingBits = prefixLength % 8;
  if (!remainingBits) return true;
  const mask = (0xff << (8 - remainingBits)) & 0xff;
  return (address[fullBytes] & mask) === (base[fullBytes] & mask);
}

function isPublicAddress(address: string, family: number): boolean {
  if (family === 4) {
    const value = ipv4ToBytes(address);
    if (value === null) return false;
    return !IPV4_BLOCKED_CIDRS.some((cidr) => {
      const [baseAddress, prefix] = cidr.split('/');
      const base = ipv4ToBytes(baseAddress);
      return base !== null && inCidr(value, base, Number(prefix));
    });
  }

  if (family !== 6) return false;
  const value = ipv6ToBytes(address);
  if (value === null) return false;

  const mappedBase = ipv6ToBytes('::ffff:0:0');
  if (mappedBase !== null && inCidr(value, mappedBase, 96)) {
    const mappedIpv4 = value.slice(12).join('.');
    return isPublicAddress(mappedIpv4, 4);
  }

  const globalUnicastBase = ipv6ToBytes('2000::');
  const specialUseCidrs = [
    ['2001::', 23],
    ['2001:db8::', 32],
    ['2002::', 16],
    ['3fff::', 20],
  ] as const;
  return globalUnicastBase !== null
    && inCidr(value, globalUnicastBase, 3)
    && !specialUseCidrs.some(([baseAddress, prefix]) => {
      const base = ipv6ToBytes(baseAddress);
      return base !== null && inCidr(value, base, prefix);
    });
}

function isAllowedUrl(url: URL): boolean {
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:')
    || url.username
    || url.password
    || (url.port && url.port !== (url.protocol === 'https:' ? '443' : '80'))
  ) {
    return false;
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    !hostname
    || hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname.endsWith('.local')
    || hostname.endsWith('.internal')
    || hostname.endsWith('.test')
    || hostname.endsWith('.invalid')
    || hostname.endsWith('.onion')
    || !hostname.includes('.') && isIP(hostname) === 0
  ) {
    return false;
  }

  const family = isIP(hostname);
  return family === 0 || isPublicAddress(hostname, family);
}

async function resolvePublicAddress(url: URL): Promise<LookupAddress | null> {
  if (!isAllowedUrl(url)) return null;

  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const family = isIP(hostname);
  const addresses = family
    ? [{ address: hostname, family }]
    : await lookup(hostname, { all: true, verbatim: true }).catch(() => []);
  if (!addresses.length || addresses.some((address) => !isPublicAddress(address.address, address.family))) {
    return null;
  }
  return addresses[0];
}

function createPinnedAgent(url: URL, address: LookupAddress): HttpAgent | HttpsAgent {
  const pinnedLookup = (
    _hostname: string,
    options: { all?: boolean } | number,
    callback: (
      error: NodeJS.ErrnoException | null,
      address: string | LookupAddress[],
      family?: number,
    ) => void,
  ) => {
    if (typeof options === 'object' && options.all) {
      callback(null, [address]);
    } else {
      callback(null, address.address, address.family);
    }
  };
  const options = { lookup: pinnedLookup };
  return url.protocol === 'https:' ? new HttpsAgent(options) : new HttpAgent(options);
}

async function readResponseBody(
  response: Awaited<ReturnType<typeof fetch>>,
  controller: AbortController,
): Promise<string | null> {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    controller.abort();
    return null;
  }
  if (!response.body) return null;

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of response.body) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.length;
    if (totalBytes > MAX_RESPONSE_BYTES) {
      controller.abort();
      return null;
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function fetchPage(url: string): Promise<{ html: string; text: string } | null> {
  const deadline = Date.now() + FETCH_TIMEOUT_MS;
  let currentUrl: URL;

  try {
    currentUrl = new URL(url);
  } catch {
    return null;
  }

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
    const address = await resolvePublicAddress(currentUrl);
    if (!address) return null;

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) return null;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), remainingMs);
    const agent = createPinnedAgent(currentUrl, address);
    let response: Awaited<ReturnType<typeof fetch>>;

    try {
      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; DentalProspectResearch/1.0)',
          Accept: 'text/html,application/xhtml+xml',
        },
        redirect: 'manual',
        signal: controller.signal,
        agent,
      });

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location || redirectCount === MAX_REDIRECTS) return null;
        try {
          currentUrl = new URL(location, currentUrl);
        } catch {
          return null;
        }
        continue;
      }

      if (!response.ok) return null;
      const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
      if (contentType && !contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
        return null;
      }

      const html = await readResponseBody(response, controller);
      if (!html || (!contentType && !/<(?:!doctype\s+html|html\b|head\b|body\b)/i.test(html))) return null;

      const $ = cheerio.load(html);
      $('script, style, noscript, template, svg, iframe').remove();
      const text = $('body').text().replace(/\s+/g, ' ').trim();
      if (text.length < 100) return null;
      return { html, text };
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
      agent.destroy();
    }
  }

  return null;
}
