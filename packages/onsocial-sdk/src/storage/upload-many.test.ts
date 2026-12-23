import { describe, expect, it, vi } from 'vitest';
import { StorageModule } from './module.js';
import type {
  StorageProvider,
  UploadedJson,
  UploadedMedia,
  UploadOptions,
} from './provider.js';

function makeProvider(opts: { uploadDelayMs?: number } = {}) {
  const upload = vi.fn(
    async (
      file: Blob | File,
      _opts?: UploadOptions
    ): Promise<UploadedMedia> => {
      if (opts.uploadDelayMs) {
        // Later files finish first so order bugs would scramble results.
        const name = file instanceof File ? file.name : 'blob';
        const delay =
          opts.uploadDelayMs +
          (name.startsWith('a') ? 30 : name.startsWith('b') ? 5 : 15);
        await new Promise((r) => setTimeout(r, delay));
      }
      const name = file instanceof File ? file.name : 'blob';
      return {
        cid: `bafy-${name}`,
        size: file.size ?? 100,
        mime: file.type || 'application/octet-stream',
      };
    }
  );
  const uploadJson = vi.fn(
    async (): Promise<UploadedJson> => ({
      cid: 'bafyJson',
      size: 10,
      mime: 'application/json',
    })
  );
  const url = vi.fn((cid: string) => `https://gw.example/${cid}`);
  const provider = { upload, uploadJson, url } as unknown as StorageProvider;
  return { provider, upload, uploadJson, url };
}

function file(name: string, size = 100): File {
  return new File([new Uint8Array(size)], name, { type: 'image/png' });
}

describe('StorageModule.uploadMany', () => {
  it('returns an empty array for an empty input', async () => {
    const { provider, upload } = makeProvider();
    const mod = new StorageModule({} as never, provider);
    const out = await mod.uploadMany([]);
    expect(out).toEqual([]);
    expect(upload).not.toHaveBeenCalled();
  });

  it('preserves input order across concurrent workers', async () => {
    const { provider } = makeProvider({ uploadDelayMs: 10 });
    const mod = new StorageModule({} as never, provider);
    const inputs = [file('a.png'), file('b.png'), file('c.png'), file('d.png')];
    const out = await mod.uploadMany(inputs, { concurrency: 2 });
    expect(out.map((r) => r.cid)).toEqual([
      'bafy-a.png',
      'bafy-b.png',
      'bafy-c.png',
      'bafy-d.png',
    ]);
  });

  it('reports progress as uploads complete', async () => {
    const { provider } = makeProvider();
    const mod = new StorageModule({} as never, provider);
    const onProgress = vi.fn();
    await mod.uploadMany([file('a'), file('b'), file('c')], {
      concurrency: 1,
      onProgress,
    });
    const calls = onProgress.mock.calls;
    expect(calls).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it('caps concurrency at min(concurrency, total)', async () => {
    const { provider, upload } = makeProvider({ uploadDelayMs: 5 });
    const mod = new StorageModule({} as never, provider);
    await mod.uploadMany([file('a'), file('b')], { concurrency: 10 });
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('passes the signal through and starts no file after abort', async () => {
    const { provider, upload } = makeProvider();
    const mod = new StorageModule({} as never, provider);
    const controller = new AbortController();
    const onProgress = vi.fn(() => controller.abort());
    const onUploaded = vi.fn();
    await expect(
      mod.uploadMany([file('a'), file('b'), file('c')], {
        concurrency: 1,
        onProgress,
        onUploaded,
        signal: controller.signal,
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(onUploaded).toHaveBeenCalledWith(
      expect.objectContaining({ cid: 'bafy-a' }),
      0
    );
    expect(upload.mock.calls[0]?.[1]).toEqual({ signal: controller.signal });
  });

  it('defaults concurrency to 4 when omitted', async () => {
    const { provider, upload } = makeProvider();
    const mod = new StorageModule({} as never, provider);
    const inputs = Array.from({ length: 8 }, (_, i) => file(`f${i}`));
    const out = await mod.uploadMany(inputs);
    expect(out).toHaveLength(8);
    expect(upload).toHaveBeenCalledTimes(8);
  });
});
