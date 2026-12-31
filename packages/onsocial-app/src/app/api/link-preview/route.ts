import { NextRequest, NextResponse } from 'next/server';
import { loadLinkPreview, parsePublicHttpUrl } from '@/lib/link-preview';
import { rejectLinkPreviewRequest } from '@/lib/link-preview-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Cached Open Graph peek for a post's primary link. First paint stays the host. */
export async function GET(request: NextRequest) {
  const rejected = rejectLinkPreviewRequest(request);
  if (rejected) return rejected;
  const raw = request.nextUrl.searchParams.get('url') ?? '';
  if (!parsePublicHttpUrl(raw)) {
    return NextResponse.json({ error: 'Invalid url' }, { status: 400 });
  }
  const preview = await loadLinkPreview(raw);
  if (!preview) {
    return NextResponse.json({ error: 'Invalid url' }, { status: 400 });
  }
  return NextResponse.json(preview, {
    headers: {
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600',
    },
  });
}
