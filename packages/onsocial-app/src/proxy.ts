import { NextResponse, type NextRequest } from 'next/server';
import {
  canonicalAtAccountPathname,
  solidWritingAliasRedirect,
  solidWritingRewritePathname,
} from '@/lib/account-route';
import {
  COLLECTIBLES_ACCOUNT_HEADER,
  COLLECTIBLES_HELD_KINDS_COOKIE,
  COLLECTIBLES_HELD_KINDS_HEADER,
  COLLECTIBLES_SEARCH_HEADER,
  collectiblesVaultAccountFromPathname,
} from '@/lib/collectibles-held-kinds';

/**
 * Edge entry: canonical `/@account` URLs, then Collectibles loading headers.
 * NEAR account ids are case-insensitive — mixed-case `/@` links 308 to the
 * lowercase path so `fetchPublicPageData` and the address bar agree.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const canonicalPath = canonicalAtAccountPathname(pathname);
  if (canonicalPath) {
    const url = request.nextUrl.clone();
    url.pathname = canonicalPath;
    // 308 keeps method + query; permanent canonical for shared / pasted links.
    return NextResponse.redirect(url, 308);
  }

  const alias = solidWritingAliasRedirect(pathname);
  if (alias) {
    const url = request.nextUrl.clone();
    url.pathname = alias;
    return NextResponse.redirect(url, 308);
  }
  const solidWriting = solidWritingRewritePathname(
    pathname,
    request.headers.get('next-url')
  );
  if (solidWriting) {
    const url = request.nextUrl.clone();
    url.pathname = solidWriting;
    return NextResponse.rewrite(url);
  }

  const account = collectiblesVaultAccountFromPathname(pathname);
  if (
    pathname !== '/collectibles' &&
    pathname !== '/collectibles/' &&
    !account
  ) {
    return NextResponse.next();
  }

  const headers = new Headers(request.headers);
  headers.set(COLLECTIBLES_SEARCH_HEADER, search);
  if (account) {
    headers.set(COLLECTIBLES_ACCOUNT_HEADER, account);
    const held = request.cookies.get(COLLECTIBLES_HELD_KINDS_COOKIE)?.value;
    if (held) headers.set(COLLECTIBLES_HELD_KINDS_HEADER, held);
  }
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    '/collectibles',
    '/collectibles/',
    // Only `/@…` account routes need the case 308 — not `/home`, `/api`, etc.
    '/@:accountId',
    '/@:accountId/:path*',
  ],
};
