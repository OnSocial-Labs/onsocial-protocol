import { NextRequest, NextResponse } from 'next/server';
import { loadLinkPreviewImage, parsePublicHttpUrl } from '@/lib/link-preview';
import { rejectLinkPreviewRequest } from '@/lib/link-preview-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Same-origin image bytes so the phone never hotlinks the remote page. */
export async function GET(request: NextRequest) {
  const rejected = rejectLinkPreviewRequest(request);
  if (rejected) return rejected;
  const raw = request.nextUrl.searchParams.get('url') ?? '';
  if (!parsePublicHttpUrl(raw)) {
    return NextResponse.json({ error: 'Invalid url' }, { status: 400 });
  }
  const image = await loadLinkPreviewImage(raw);
  if (!image) {
    return NextResponse.json({ error: 'Image not found' }, { status: 404 });
  }
  return new NextResponse(Buffer.from(image.bytes), {
    status: 200,
    headers: {
      'Content-Type': image.contentType,
      'Cache-Control': 'public, max-age=86400, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}
