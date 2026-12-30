import { stringifyHasuraScalars } from '@onsocial/sdk';
import { NextRequest, NextResponse } from 'next/server';
import { ACTIVE_API_URL } from '@/lib/app-config';
import { getServerApiKey } from '@/lib/create-server-onsocial-client';
import {
  E2E_GRAPH_COOKIE,
  e2eGraphStubsAllowed,
  extractGraphRequest,
  resolveE2eGraphStub,
} from '@/lib/e2e-graph-stubs';
import {
  isOnApiSameOriginRequest,
  onApiDeploymentOrigins,
} from '@/lib/onapi-proxy-origin';
import {
  SUMMARY_CLIENT_IP_HEADER,
  platformClientIp,
} from '@/lib/platform-client-ip';
import { resolveOnApiProxyCacheControl } from '@/lib/public-read-cache';
import {
  SCARCES_TOKEN_GATEWAY_TIMEOUT_MS,
  isScarcesTokenGatewayTimeout,
  isScarcesTokenRead,
  noteScarcesTokenGatewayFailure,
  noteScarcesTokenGatewaySuccess,
  readScarcesTokenFallback,
  scarcesTokenGatewayCoolingOff,
  shouldFallbackScarcesTokenGateway,
  type ScarcesTokenFallbackResult,
} from '@/server/scarces-token-fallback';
import {
  ALLOWED_PROXY_ROUTES,
  SUMMARY_VIEWER_TOKEN_HEADER,
  type AllowedProxyRoute,
  type ProxyBodyKind,
} from '../allowed-proxy-routes';
import { DM_APP_MEDIA_PROXY_MAX_BYTES } from '@/features/messages/dm-plaintext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FORWARDED_RESPONSE_HEADERS = [
  'content-type',
  'cache-control',
  'x-onsocial-dm-media-content-type',
  'x-onsocial-dm-media-nonce',
  'x-onsocial-dm-media-sha256',
] as const;

const DM_REQUEST_HEADERS = [
  'x-onsocial-dm-device',
  'x-onsocial-dm-sig',
  'x-onsocial-dm-ts',
] as const;

function isDmV1Path(pathSegments: string[]): boolean {
  return (
    pathSegments[0] === 'developer' &&
    pathSegments[1] === 'dm' &&
    pathSegments[2] === 'v1'
  );
}

function pathMatchesAllowed(routePath: string, path: string): boolean {
  if (routePath.endsWith('/*')) {
    const prefix = routePath.slice(0, -2);
    if (!path.startsWith(`${prefix}/`)) return false;
    // Exactly one wildcard segment (job id, etc.).
    return path.slice(prefix.length + 1).split('/').length === 1;
  }
  return routePath === path;
}

function findAllowedRoute(
  method: string,
  pathSegments: string[]
): AllowedProxyRoute | null {
  if (
    pathSegments.some(
      (segment) => segment.length === 0 || segment === '.' || segment === '..'
    )
  ) {
    return null;
  }
  const path = pathSegments.join('/');
  return (
    ALLOWED_PROXY_ROUTES.find(
      (route) => route.method === method && pathMatchesAllowed(route.path, path)
    ) ?? null
  );
}

function buildTargetUrl(pathSegments: string[], search: string): string {
  const base = ACTIVE_API_URL.replace(/\/$/, '');
  const path = pathSegments.map(encodeURIComponent).join('/');
  return `${base}/${path}${search}`;
}

function isSameOriginRequest(request: NextRequest): boolean {
  return isOnApiSameOriginRequest({
    origin: request.headers.get('origin'),
    referer: request.headers.get('referer'),
    secFetchSite: request.headers.get('sec-fetch-site'),
    nextOrigin: request.nextUrl.origin,
    host: request.headers.get('host'),
    forwardedHost: request.headers.get('x-forwarded-host'),
    forwardedProto: request.headers.get('x-forwarded-proto'),
    protocol: request.nextUrl.protocol,
    extraOrigins: onApiDeploymentOrigins(),
  });
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown upstream error';
}

function upstreamResponse(
  status: number,
  body: BodyInit | null,
  upstreamHeaders: { get(name: string): string | null },
  cacheControl: string | null
): NextResponse {
  const responseHeaders = new Headers({ 'Cache-Control': 'no-store' });
  for (const headerName of FORWARDED_RESPONSE_HEADERS) {
    const value = upstreamHeaders.get(headerName);
    if (value) responseHeaders.set(headerName, value);
  }
  if (cacheControl) responseHeaders.set('Cache-Control', cacheControl);
  return new NextResponse(body, {
    status,
    headers: responseHeaders,
  });
}

function scarcesTokenFallbackResponse(
  result: ScarcesTokenFallbackResult,
  cacheControl: string | null,
  upstreamHeaders?: Headers
): NextResponse {
  if (result.kind === 'upstream') {
    const headers = upstreamHeaders ?? new Headers();
    if (!headers.get('content-type') && result.contentType) {
      headers.set('content-type', result.contentType);
    }
    return upstreamResponse(result.status, result.body, headers, cacheControl);
  }
  return new NextResponse(result.body, {
    status: result.status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': cacheControl ?? 'no-store',
    },
  });
}

function readBearerToken(authorization: string | null): string | null {
  if (!authorization) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  return match?.[1] ?? null;
}

async function getForwardedBody(
  request: NextRequest,
  bodyKind: ProxyBodyKind
): Promise<BodyInit | undefined> {
  if (bodyKind === 'none') return undefined;
  if (bodyKind === 'form') return request.formData();
  if (bodyKind === 'binary') {
    const bytes = await request.arrayBuffer();
    return bytes.byteLength > 0 ? bytes : undefined;
  }

  const body = await request.text();
  return body.length > 0 ? body : undefined;
}

async function proxyOnApiRequest(
  request: NextRequest,
  pathSegments: string[]
): Promise<NextResponse> {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { error: 'Cross-origin OnAPI proxy requests are not allowed' },
      { status: 403 }
    );
  }

  if (
    e2eGraphStubsAllowed() &&
    request.method === 'POST' &&
    pathSegments.join('/') === 'graph/query'
  ) {
    const cookieValue = request.cookies.get(E2E_GRAPH_COOKIE)?.value;
    if (cookieValue) {
      const { query, variables } = extractGraphRequest(
        await request.clone().text()
      );
      const stub = resolveE2eGraphStub({
        query,
        variables,
        cookieValue,
      });
      if (stub) {
        return NextResponse.json(stringifyHasuraScalars(stub), {
          headers: { 'Cache-Control': 'no-store' },
        });
      }
    }
  }

  const route = findAllowedRoute(request.method, pathSegments);
  if (!route) {
    return NextResponse.json(
      { error: 'OnAPI proxy route is not allowed' },
      { status: 404 }
    );
  }

  const apiKey = getServerApiKey();
  if (!apiKey && !route.optionalApiKey && !route.forwardAuthorization) {
    return NextResponse.json(
      { error: 'ONSOCIAL_API_KEY is not configured for this app' },
      { status: 503 }
    );
  }

  const headers = new Headers();
  if (route.forwardAuthorization) {
    const authorization = request.headers.get('authorization');
    if (!authorization?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      );
    }
    headers.set('Authorization', authorization);
  } else if (apiKey) {
    headers.set('X-API-Key', apiKey);
    if (route.forwardViewerToken) {
      const token = readBearerToken(request.headers.get('authorization'));
      if (token) headers.set(SUMMARY_VIEWER_TOKEN_HEADER, token);
      const clientIp = platformClientIp(request.headers);
      if (clientIp) headers.set(SUMMARY_CLIENT_IP_HEADER, clientIp);
    }
  }

  if (route.body === 'json') {
    headers.set(
      'Content-Type',
      request.headers.get('content-type') ?? 'application/json'
    );
  } else if (route.body === 'binary') {
    const contentType = request.headers.get('content-type');
    if (contentType) headers.set('Content-Type', contentType);
  }

  if (isDmV1Path(pathSegments)) {
    for (const name of DM_REQUEST_HEADERS) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
  }

  const targetUrl = buildTargetUrl(pathSegments, request.nextUrl.search);
  const proxyPath = pathSegments.join('/');
  const responseCache = (status: number, pinNoStore = false) =>
    resolveOnApiProxyCacheControl({
      method: request.method,
      path: proxyPath,
      status,
      headers: request.headers,
      forwardAuthorization: Boolean(route.forwardAuthorization),
      pinNoStore,
    });
  const scarcesTokenRead = isScarcesTokenRead(request.method, pathSegments);
  const scarcesTokenId = scarcesTokenRead
    ? (request.nextUrl.searchParams.get('tokenId')?.trim() ?? '')
    : '';
  const scarcesTokenFallback = scarcesTokenRead && scarcesTokenId.length > 0;

  if (scarcesTokenFallback && scarcesTokenGatewayCoolingOff()) {
    const result = await readScarcesTokenFallback({
      tokenId: scarcesTokenId,
      reason: 'cool_off',
    });
    return scarcesTokenFallbackResponse(result, 'no-store');
  }

  const init: RequestInit = {
    method: request.method,
    headers,
    cache: 'no-store',
  };
  if (scarcesTokenRead) {
    init.signal = AbortSignal.any([
      request.signal,
      AbortSignal.timeout(SCARCES_TOKEN_GATEWAY_TIMEOUT_MS),
    ]);
  } else {
    init.signal = request.signal;
  }

  const body = await getForwardedBody(request, route.body);
  if (
    isDmV1Path(pathSegments) &&
    route.body === 'binary' &&
    request.method === 'POST' &&
    body instanceof ArrayBuffer &&
    body.byteLength > DM_APP_MEDIA_PROXY_MAX_BYTES
  ) {
    return NextResponse.json(
      { error: 'Photos and videos need to be 4 MB or smaller.' },
      { status: 413, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  if (body) init.body = body;

  const dmRoute = isDmV1Path(pathSegments);
  try {
    const response = await fetch(targetUrl, init);
    if (route.body === 'binary' && request.method === 'GET') {
      return upstreamResponse(
        response.status,
        response.body,
        response.headers,
        responseCache(response.status, dmRoute)
      );
    }
    if (route.body === 'binary') {
      const bytes = await response.arrayBuffer();
      return upstreamResponse(
        response.status,
        bytes,
        response.headers,
        responseCache(response.status, dmRoute)
      );
    }
    const responseBody = await response.text();
    if (
      scarcesTokenFallback &&
      shouldFallbackScarcesTokenGateway(response.status, responseBody)
    ) {
      noteScarcesTokenGatewayFailure();
      const result = await readScarcesTokenFallback({
        tokenId: scarcesTokenId,
        reason: 'http',
        upstream: {
          status: response.status,
          body: responseBody,
          contentType: response.headers.get('content-type'),
        },
      });
      return scarcesTokenFallbackResponse(result, 'no-store', response.headers);
    }
    if (scarcesTokenRead && response.ok) {
      noteScarcesTokenGatewaySuccess();
    }
    return upstreamResponse(
      response.status,
      responseBody,
      response.headers,
      responseCache(response.status, dmRoute)
    );
  } catch (error) {
    if (scarcesTokenFallback) {
      noteScarcesTokenGatewayFailure();
      const result = await readScarcesTokenFallback({
        tokenId: scarcesTokenId,
        reason: isScarcesTokenGatewayTimeout(error) ? 'timeout' : 'network',
      });
      return scarcesTokenFallbackResponse(result, 'no-store');
    }
    return NextResponse.json(
      {
        error: 'OnSocial gateway unreachable',
        detail: getErrorMessage(error),
      },
      { status: 502 }
    );
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  return proxyOnApiRequest(request, path);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  return proxyOnApiRequest(request, path);
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  return proxyOnApiRequest(request, path);
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      Allow: 'GET, POST, DELETE, OPTIONS',
    },
  });
}
