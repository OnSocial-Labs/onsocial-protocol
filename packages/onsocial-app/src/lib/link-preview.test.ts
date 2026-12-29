import { describe, expect, it } from 'vitest';
import {
  isPrivateAddress,
  parseLinkPreviewHtml,
  parsePublicHttpUrl,
} from './link-preview';

describe('parsePublicHttpUrl', () => {
  it('accepts a public https URL', () => {
    expect(
      parsePublicHttpUrl('https://meet.google.com/yke-hftp-yci')?.hostname
    ).toBe('meet.google.com');
  });

  it('rejects localhost, private IPs, credentials, and odd ports', () => {
    expect(parsePublicHttpUrl('http://localhost/admin')).toBeNull();
    expect(parsePublicHttpUrl('http://127.0.0.1/')).toBeNull();
    expect(parsePublicHttpUrl('http://192.168.0.8/')).toBeNull();
    expect(parsePublicHttpUrl('http://169.254.169.254/latest')).toBeNull();
    expect(parsePublicHttpUrl('http://[::ffff:169.254.169.254]/')).toBeNull();
    expect(parsePublicHttpUrl('http://[::ffff:127.0.0.1]/')).toBeNull();
    expect(parsePublicHttpUrl('http://[::ffff:a9fe:a9fe]/')).toBeNull();
    expect(
      parsePublicHttpUrl('http://[0:0:0:0:0:ffff:169.254.169.254]/')
    ).toBeNull();
    expect(parsePublicHttpUrl('http://[64:ff9b::169.254.169.254]/')).toBeNull();
    expect(parsePublicHttpUrl('http://[fe80::1]/')).toBeNull();
    expect(parsePublicHttpUrl('http://[ff02::1]/')).toBeNull();
    expect(parsePublicHttpUrl('https://user:pass@example.com/')).toBeNull();
    expect(parsePublicHttpUrl('https://example.com:8080/')).toBeNull();
    expect(parsePublicHttpUrl('file:///etc/passwd')).toBeNull();
  });
});

describe('isPrivateAddress', () => {
  it('flags loopback and metadata ranges', () => {
    expect(isPrivateAddress('127.0.0.1')).toBe(true);
    expect(isPrivateAddress('10.0.0.4')).toBe(true);
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
    expect(isPrivateAddress('::ffff:a9fe:a9fe')).toBe(true);
    expect(isPrivateAddress('::ffff:7f00:1')).toBe(true);
    expect(isPrivateAddress('::ffff:169.254.169.254')).toBe(true);
    expect(isPrivateAddress('64:ff9b::a9fe:a9fe')).toBe(true);
    expect(isPrivateAddress('fe80::1')).toBe(true);
    expect(isPrivateAddress('febf::1')).toBe(true);
    expect(isPrivateAddress('ff02::1')).toBe(true);
    expect(isPrivateAddress('2001:4860:4860::8888')).toBe(false);
  });
});

describe('parseLinkPreviewHtml', () => {
  it('reads Open Graph tags and resolves a relative image', () => {
    const html = `
      <html><head>
        <meta property="og:title" content="Room &amp; notes">
        <meta property="og:description" content="Bring an idea.">
        <meta property="og:image" content="/cover.jpg">
        <title>Ignored</title>
      </head></html>
    `;
    expect(
      parseLinkPreviewHtml(
        html,
        new URL('https://meet.google.com/yke-hftp-yci')
      )
    ).toEqual({
      url: 'https://meet.google.com/yke-hftp-yci',
      host: 'meet.google.com',
      title: 'Room & notes',
      description: 'Bring an idea.',
      image: 'https://meet.google.com/cover.jpg',
    });
  });

  it('falls back to the document title', () => {
    const preview = parseLinkPreviewHtml(
      '<html><head><title>Calendar</title></head></html>',
      new URL('https://example.com/event')
    );
    expect(preview.title).toBe('Calendar');
    expect(preview.image).toBeNull();
  });
});
