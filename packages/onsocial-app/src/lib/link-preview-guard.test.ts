import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import {
  rejectLinkPreviewRequest,
  resetLinkPreviewGuardForTests,
} from './link-preview-guard';

function request(headers: Record<string, string>): NextRequest {
  return new NextRequest(
    'https://app.onsocial.test/api/link-preview?url=https://example.com',
    {
      headers,
    }
  );
}

describe('link preview guard', () => {
  it('rejects a cross-site preview fetch', () => {
    resetLinkPreviewGuardForTests();
    const rejected = rejectLinkPreviewRequest(
      request({ 'sec-fetch-site': 'cross-site' })
    );
    expect(rejected?.status).toBe(403);
  });

  it('rate limits a burst from one address', () => {
    resetLinkPreviewGuardForTests();
    const headers = {
      'sec-fetch-site': 'same-origin',
      'x-real-ip': '203.0.113.8',
    };
    for (let i = 0; i < 30; i += 1) {
      expect(rejectLinkPreviewRequest(request(headers))).toBeNull();
    }
    expect(rejectLinkPreviewRequest(request(headers))?.status).toBe(429);
  });
});
