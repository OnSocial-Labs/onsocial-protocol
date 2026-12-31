import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { createAppCache } from '@/lib/app-cache';
import type { LinkPreview } from '@/lib/link-preview-types';

export type { LinkPreview };

const MAX_URL_CHARS = 2048;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 4000;
const MAX_HTML_BYTES = 512 * 1024;
const MAX_IMAGE_BYTES = 1_500_000;
const PREVIEW_TTL_MS = 60 * 60 * 1000;
const MISS_TTL_MS = 10 * 60 * 1000;

const previewCache = createAppCache<LinkPreview>({
  name: 'link-preview',
  max: 256,
  ttlMs: PREVIEW_TTL_MS,
});

const missCache = createAppCache<true>({
  name: 'link-preview-miss',
  max: 256,
  ttlMs: MISS_TTL_MS,
});

const BLOCKED_HOSTS = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.google.com',
]);

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function metaContent(html: string, keys: string[]): string | null {
  for (const key of keys) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const named = new RegExp(
      `<meta\\b[^>]*(?:property|name)=["']${escaped}["'][^>]*content=["']([^"']+)["'][^>]*>`,
      'i'
    );
    const namedFlip = new RegExp(
      `<meta\\b[^>]*content=["']([^"']+)["'][^>]*(?:property|name)=["']${escaped}["'][^>]*>`,
      'i'
    );
    const match = html.match(named) ?? html.match(namedFlip);
    const raw = match?.[1]?.trim();
    if (raw) return decodeHtml(raw);
  }
  return null;
}

function pageTitle(html: string): string | null {
  const match = html.match(/<title\b[^>]*>([^<]+)<\/title>/i);
  const raw = match?.[1]?.trim();
  return raw ? decodeHtml(raw) : null;
}

function ipv4Private(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function ipv4FromHextets(hi: number, lo: number): string {
  return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
}

/** Expand any IPv6 spelling, including a dotted IPv4 tail, to eight hextets. */
function ipv6Hextets(ip: string): number[] | null {
  let value = ip.toLowerCase();
  const dotted = value.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted?.[1] && dotted[2]) {
    const parts = dotted[2].split('.').map((part) => Number(part));
    if (
      parts.length !== 4 ||
      parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
    ) {
      return null;
    }
    const hi = ((parts[0] ?? 0) << 8) | (parts[1] ?? 0);
    const lo = ((parts[2] ?? 0) << 8) | (parts[3] ?? 0);
    value = `${dotted[1]}${hi.toString(16)}:${lo.toString(16)}`;
  }
  const halves = value.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const hex = /^[0-9a-f]{1,4}$/;
  if (
    left.some((part) => !hex.test(part)) ||
    right.some((part) => !hex.test(part))
  ) {
    return null;
  }
  if (halves.length === 1) {
    if (left.length !== 8) return null;
    return left.map((part) => Number.parseInt(part, 16));
  }
  const fill = 8 - left.length - right.length;
  if (fill < 0) return null;
  return [...left, ...Array.from({ length: fill }, () => '0'), ...right].map(
    (part) => Number.parseInt(part, 16)
  );
}

function ipv6Private(ip: string): boolean {
  const hextets = ipv6Hextets(ip);
  if (!hextets) return true;
  const first = hextets[0] ?? 0;
  if (hextets.every((part) => part === 0)) return true;
  if (hextets.slice(0, 7).every((part) => part === 0) && hextets[7] === 1) {
    return true;
  }
  // Unique local, link-local, multicast, discard, and documentation.
  if ((first & 0xfe00) === 0xfc00) return true;
  if ((first & 0xffc0) === 0xfe80) return true;
  if ((first & 0xff00) === 0xff00) return true;
  if (first === 0x0100 && hextets.slice(1).every((part) => part === 0)) {
    return true;
  }
  if (first === 0x2001 && hextets[1] === 0x0db8) return true;
  const mapped =
    hextets.slice(0, 5).every((part) => part === 0) && hextets[5] === 0xffff;
  const compatible =
    hextets.slice(0, 6).every((part) => part === 0) &&
    ((hextets[6] ?? 0) !== 0 || (hextets[7] ?? 0) > 1);
  const nat64 =
    first === 0x0064 &&
    hextets[1] === 0xff9b &&
    hextets.slice(2, 6).every((part) => part === 0);
  if (mapped || compatible || nat64) {
    return ipv4Private(ipv4FromHextets(hextets[6] ?? 0, hextets[7] ?? 0));
  }
  return false;
}

export function isPrivateAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return ipv4Private(ip);
  if (version === 6) return ipv6Private(ip);
  return true;
}

function hostnameBlocked(hostname: string): boolean {
  const host = hostname.replace(/\.$/, '').toLowerCase();
  if (!host) return true;
  if (BLOCKED_HOSTS.has(host)) return true;
  if (
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.lan')
  ) {
    return true;
  }
  return false;
}

/** Parse and reject URLs that must never be fetched. */
export function parsePublicHttpUrl(raw: string): URL | null {
  const value = raw.trim();
  if (!value || value.length > MAX_URL_CHARS) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') return null;
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (hostnameBlocked(host)) return null;
  if (isIP(host) && isPrivateAddress(host)) return null;
  return parsed;
}

export async function resolvePublicHttpUrl(
  raw: string
): Promise<{ url: URL; addresses: string[] }> {
  const parsed = parsePublicHttpUrl(raw);
  if (!parsed) {
    throw new Error('blocked-url');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return { url: parsed, addresses: [host] };
  const records = await lookup(host, { all: true, verbatim: true });
  if (records.length === 0) throw new Error('blocked-url');
  const addresses: string[] = [];
  for (const record of records) {
    if (isPrivateAddress(record.address)) throw new Error('blocked-url');
    addresses.push(record.address);
  }
  return { url: parsed, addresses };
}

export async function assertPublicHttpUrl(raw: string): Promise<URL> {
  return (await resolvePublicHttpUrl(raw)).url;
}

function fetchPinned(
  url: URL,
  addresses: string[],
  accept: string
): Promise<Response> {
  const address = addresses[0];
  if (!address) return Promise.reject(new Error('blocked-url'));
  const transport = url.protocol === 'https:' ? httpsRequest : httpRequest;
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  return new Promise((resolve, reject) => {
    const req = transport(
      {
        protocol: url.protocol,
        hostname: address,
        servername: url.hostname.replace(/^\[|\]$/g, ''),
        port,
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        headers: {
          Host: url.host,
          Accept: accept,
          'User-Agent': 'OnSocialLinkPreview/1.0',
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
        });
        res.on('end', () => {
          const headers = new Headers();
          for (const [key, value] of Object.entries(res.headers)) {
            if (value == null) continue;
            headers.set(key, Array.isArray(value) ? value.join(', ') : value);
          }
          resolve(
            new Response(Buffer.concat(chunks), {
              status: res.statusCode ?? 502,
              headers,
            })
          );
        });
      }
    );
    req.setTimeout(FETCH_TIMEOUT_MS, () => {
      req.destroy(new Error('timeout'));
    });
    req.on('error', reject);
    req.end();
  });
}

async function readCapped(
  response: Response,
  maxBytes: number
): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error('too-large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function fetchPublic(
  start: URL,
  accept: string
): Promise<{ url: URL; response: Response }> {
  let current = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const pinned = await resolvePublicHttpUrl(current.toString());
    current = pinned.url;
    const response = await fetchPinned(current, pinned.addresses, accept);
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new Error('bad-redirect');
      current = new URL(location, current);
      continue;
    }
    return { url: current, response };
  }
  throw new Error('too-many-redirects');
}

function resolveMaybeUrl(value: string | null, base: URL): string | null {
  if (!value) return null;
  try {
    const resolved = new URL(value, base);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    return parsePublicHttpUrl(resolved.toString())?.toString() ?? null;
  } catch {
    return null;
  }
}

export function parseLinkPreviewHtml(html: string, pageUrl: URL): LinkPreview {
  const title =
    metaContent(html, ['og:title', 'twitter:title']) ?? pageTitle(html);
  const description = metaContent(html, [
    'og:description',
    'twitter:description',
    'description',
  ]);
  const image = resolveMaybeUrl(
    metaContent(html, ['og:image', 'twitter:image', 'twitter:image:src']),
    pageUrl
  );
  return {
    url: pageUrl.toString(),
    host: pageUrl.hostname.replace(/^www\./i, ''),
    title: title ? title.slice(0, 180) : null,
    description: description ? description.slice(0, 240) : null,
    image,
  };
}

function hostOnly(url: URL): LinkPreview {
  return {
    url: url.toString(),
    host: url.hostname.replace(/^www\./i, ''),
    title: null,
    description: null,
    image: null,
  };
}

export async function loadLinkPreview(
  raw: string
): Promise<LinkPreview | null> {
  const parsed = parsePublicHttpUrl(raw);
  if (!parsed) return null;
  const key = parsed.toString();
  const cached = previewCache.get(key);
  if (cached) return cached;
  if (missCache.get(key)) return hostOnly(parsed);

  try {
    const { url, response } = await fetchPublic(
      parsed,
      'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1'
    );
    if (!response.ok) {
      missCache.set(key, true);
      return hostOnly(url);
    }
    const type = response.headers.get('content-type') ?? '';
    if (type && !/html|xml|text\/plain/i.test(type)) {
      missCache.set(key, true);
      return hostOnly(url);
    }
    const bytes = await readCapped(response, MAX_HTML_BYTES);
    const html = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const preview = parseLinkPreviewHtml(html, url);
    previewCache.set(key, preview);
    return preview;
  } catch {
    missCache.set(key, true);
    return hostOnly(parsed);
  }
}

const IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export async function loadLinkPreviewImage(
  raw: string
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  const parsed = parsePublicHttpUrl(raw);
  if (!parsed) return null;
  try {
    const { response } = await fetchPublic(
      parsed,
      'image/avif,image/webp,image/apng,image/*,*/*;q=0.1'
    );
    if (!response.ok) return null;
    const type = (response.headers.get('content-type') ?? '')
      .split(';')[0]
      ?.trim()
      .toLowerCase();
    if (!type || !IMAGE_TYPES.has(type)) return null;
    const bytes = await readCapped(response, MAX_IMAGE_BYTES);
    if (bytes.byteLength === 0) return null;
    return { bytes, contentType: type };
  } catch {
    return null;
  }
}
