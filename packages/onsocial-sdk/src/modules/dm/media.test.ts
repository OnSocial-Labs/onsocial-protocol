import { describe, expect, it, vi } from 'vitest';
import { DM_V1_MEDIA_DOMAIN } from './domain.js';
import { DmModule } from './module.js';
import { openDmMedia, sealDmMedia } from './media.js';
import { generateDmDevice } from './crypto.js';
import { HttpClient } from '../../internal/http.js';

describe('DM v1 encrypted media', () => {
  it('round-trips an image blob under the media domain label', () => {
    const plaintext = new TextEncoder().encode('png-bytes');
    const sealed = sealDmMedia(plaintext);
    expect(sealed.ciphertext).not.toEqual(plaintext);
    expect(openDmMedia(sealed)).toEqual(plaintext);
    expect(DM_V1_MEDIA_DOMAIN).toBe('onsocial-dm-v1:media');
    const tampered = new Uint8Array(sealed.ciphertext);
    tampered[0] ^= 0xff;
    expect(() => openDmMedia({ ...sealed, ciphertext: tampered })).toThrow(
      /could not be opened/i
    );
  });

  it('uploads ciphertext and downloads it back', async () => {
    const device = generateDmDevice();
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      const target = String(url);
      expect(target).toContain('/developer/dm/v1/media');
      const headers = init?.headers as Record<string, string>;
      expect(headers['x-onsocial-dm-device']).toBe(device.id);
      if (init?.method === 'POST') {
        const form = init.body as FormData;
        expect(form.get('contentType')).toBe('video/mp4');
        expect(form.get('file')).toBeTruthy();
        return {
          ok: true,
          status: 201,
          json: async () => ({
            media: {
              id: '0123456789abcdef',
              contentType: 'video/mp4',
              byteLength: 4,
              sha256: 'abc',
              nonce: 'bm9uY2U=',
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          }),
          headers: new Headers(),
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      const cipher = new Uint8Array(new TextEncoder().encode('cipher'));
      return {
        ok: true,
        status: 200,
        headers: new Headers({
          'X-OnSocial-DM-Media-Content-Type': 'video/mp4',
          'X-OnSocial-DM-Media-Nonce': nonceOf(cipher),
          'X-OnSocial-DM-Media-Sha256': 'abc',
        }),
        arrayBuffer: async () => cipher.buffer,
        json: async () => ({}),
      };
    });
    const mod = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: fetch as unknown as typeof fetch,
      })
    );
    const uploaded = await mod.uploadMedia({
      accountId: 'alice.near',
      device,
      contentType: 'video/mp4',
      plaintext: new TextEncoder().encode('clip'),
      id: '0123456789abcdef',
    });
    expect(uploaded.media.id).toBe('0123456789abcdef');
    expect(uploaded.key).toHaveLength(32);
    const downloaded = await mod.downloadMedia({
      accountId: 'bob.near',
      device,
      id: '0123456789abcdef',
    });
    expect(downloaded.contentType).toBe('video/mp4');
    expect(new TextDecoder().decode(downloaded.ciphertext)).toBe('cipher');
  });
});

function nonceOf(_cipher: Uint8Array): string {
  const nonce = new Uint8Array(24);
  nonce[0] = 7;
  let binary = '';
  for (const byte of nonce) binary += String.fromCharCode(byte);
  return btoa(binary);
}
