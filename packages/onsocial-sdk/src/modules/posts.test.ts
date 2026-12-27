import { afterEach, describe, expect, it, vi } from 'vitest';
import { SocialModule, resolvePostMedia } from './social.js';
import { PostsModule } from './posts.js';
import type { GroupsModule } from './groups.js';
import type { StorageProvider } from '../storage/provider.js';
import { probeBlobDimensions } from '../internal/media-dimensions.js';
import { captureBlobVideoPoster } from '../internal/media-poster.js';

vi.mock('../internal/media-dimensions.js', () => ({
  probeBlobDimensions: vi.fn(async () => ({})),
}));

vi.mock('../internal/media-poster.js', () => ({
  captureBlobVideoPoster: vi.fn(async () => null),
}));

const probeMock = vi.mocked(probeBlobDimensions);
const posterMock = vi.mocked(captureBlobVideoPoster);

afterEach(() => {
  probeMock.mockReset().mockResolvedValue({});
  posterMock.mockReset().mockResolvedValue(null);
});

function makeProvider(): StorageProvider & { uploads: Array<Blob | File> } {
  const uploads: Array<Blob | File> = [];
  return {
    uploads,
    upload: vi.fn(async (file: Blob | File) => {
      uploads.push(file);
      return {
        cid: `bafy-${uploads.length}`,
        mime: file.type || 'application/octet-stream',
        size: file.size,
      };
    }),
    uploadJson: vi.fn(async () => ({
      cid: 'bafy-json',
      mime: 'application/json',
      size: 0,
    })),
    url: (cid: string) => `https://cdn/${cid}`,
  } as unknown as StorageProvider & { uploads: Array<Blob | File> };
}

describe('resolvePostMedia', () => {
  it('returns input unchanged when no files / image', async () => {
    const provider = makeProvider();
    const post = { text: 'hi' } as const;
    const out = await resolvePostMedia(post, provider);
    expect(out).toBe(post);
  });

  it('uploads files[] and emits MediaRef entries with mime/size', async () => {
    const provider = makeProvider();
    const cover = new File(['cover'], 'cover.webp', { type: 'image/webp' });
    const audio = new File(['audio'], 'song.mp3', { type: 'audio/mpeg' });
    const out = await resolvePostMedia(
      { text: 'new track', files: [audio, cover] },
      provider
    );
    expect('files' in out).toBe(false);
    expect(out.media).toEqual([
      { cid: 'bafy-1', mime: 'audio/mpeg', size: audio.size },
      { cid: 'bafy-2', mime: 'image/webp', size: cover.size },
    ]);
  });

  it('prepends image:File as ipfs:// string', async () => {
    const provider = makeProvider();
    const img = new File(['img'], 'x.png', { type: 'image/png' });
    const out = await resolvePostMedia(
      { text: 'gm', image: img, media: ['ipfs://existing'] },
      provider
    );
    expect('image' in out).toBe(false);
    expect(out.media).toEqual(['ipfs://bafy-1', 'ipfs://existing']);
  });

  it('merges image + files + pre-existing media, image first', async () => {
    const provider = makeProvider();
    const img = new File(['img'], 'x.png', { type: 'image/png' });
    const f1 = new File(['f1'], 'f1.webp', { type: 'image/webp' });
    const out = await resolvePostMedia(
      {
        text: 'mixed',
        image: img,
        files: [f1],
        media: ['ipfs://preexisting'],
      },
      provider
    );
    expect(out.media).toEqual([
      'ipfs://bafy-1',
      { cid: 'bafy-2', mime: 'image/webp', size: f1.size },
      'ipfs://preexisting',
    ]);
  });

  it('passes through arbitrary custom fields unchanged', async () => {
    const provider = makeProvider();
    const file = new File(['x'], 'x.webp', { type: 'image/webp' });
    const out = await resolvePostMedia(
      {
        text: 'hi',
        files: [file],
        channel: 'music',
        x: { myApp: { gameId: 'g1' } },
        customTopLevel: 'keep me',
      },
      provider
    );
    expect(out.channel).toBe('music');
    expect(out.x).toEqual({ myApp: { gameId: 'g1' } });
    expect(out.customTopLevel).toBe('keep me');
  });

  it('attaches probed width/height hints to files[] media refs', async () => {
    probeMock.mockImplementation(async (_blob, mime) =>
      mime.startsWith('image/') ? { width: 3000, height: 2000 } : {}
    );
    const provider = makeProvider();
    const audio = new File(['audio'], 'song.mp3', { type: 'audio/mpeg' });
    const cover = new File(['cover'], 'cover.webp', { type: 'image/webp' });
    const out = await resolvePostMedia(
      { text: 'new track', files: [audio, cover] },
      provider
    );
    expect(probeMock).toHaveBeenCalledTimes(2);
    expect(out.media).toEqual([
      { cid: 'bafy-1', mime: 'audio/mpeg', size: audio.size },
      {
        cid: 'bafy-2',
        mime: 'image/webp',
        size: cover.size,
        width: 3000,
        height: 2000,
      },
    ]);
  });

  it('uploads a video poster still beside the clip when capture succeeds', async () => {
    probeMock.mockResolvedValue({ width: 1280, height: 720 });
    posterMock.mockResolvedValue(
      new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' })
    );
    const posterCid =
      'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';
    const provider = makeProvider();
    provider.upload = vi.fn(async (file: Blob | File) => {
      provider.uploads.push(file);
      return {
        cid: file.type === 'image/jpeg' ? posterCid : 'bafy-1',
        mime: file.type || 'application/octet-stream',
        size: file.size,
      };
    });
    const clip = new File(['vid'], 'clip.mp4', { type: 'video/mp4' });
    const out = await resolvePostMedia(
      { text: 'clip', files: [clip] },
      provider
    );
    expect(posterMock).toHaveBeenCalledTimes(1);
    expect(provider.upload).toHaveBeenCalledTimes(2);
    expect(out.media).toEqual([
      {
        cid: 'bafy-1',
        mime: 'video/mp4',
        size: clip.size,
        width: 1280,
        height: 720,
        poster: posterCid,
      },
    ]);
  });

  it('probes and uploads each file concurrently', async () => {
    let resolveUpload: ((v: unknown) => void) | undefined;
    const provider = {
      uploads: [],
      upload: vi.fn(
        () =>
          new Promise((resolve) => {
            resolveUpload = resolve;
          })
      ),
      uploadJson: vi.fn(),
      url: (cid: string) => `https://cdn/${cid}`,
    } as unknown as StorageProvider & { uploads: Array<Blob | File> };
    let probeSettled = false;
    probeMock.mockImplementation(async () => {
      // If the probe were awaited before the upload started, this would only
      // settle after the upload — resolve the upload from inside the probe
      // instead and assert the pipeline still completes.
      probeSettled = true;
      return { width: 100, height: 50 };
    });
    const pending = resolvePostMedia(
      { text: 'gm', files: [new File(['x'], 'x.png', { type: 'image/png' })] },
      provider
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(probeSettled).toBe(true); // probe kicked off without upload result
    resolveUpload!({ cid: 'bafy-1', mime: 'image/png', size: 1 });
    const out = await pending;
    expect(out.media).toEqual([
      { cid: 'bafy-1', mime: 'image/png', size: 1, width: 100, height: 50 },
    ]);
  });
});

describe('SocialModule.post with files[]', () => {
  it('uploads each file via the provider and writes MediaRef entries', async () => {
    const postSpy = vi.fn(async (path: string) => {
      if (path.startsWith('/compose/prepare/')) {
        const calls = postSpy.mock.calls as unknown as Array<
          [string, Record<string, unknown>]
        >;
        const last = calls[calls.length - 1][1];
        return {
          action: { type: 'set', __body: last },
          target_account: 'core.onsocial.testnet',
        };
      }
      if (path === '/relay/delegate') return { txHash: 'tx' };
      throw new Error(`unexpected POST ${path}`);
    });
    const session = {
      signComposeDelegate: vi.fn(async () => ({
        base64: 'BASE64_DELEGATE_BLOB',
        nonce: 1,
      })),
    };
    const provider = makeProvider();
    const social = new SocialModule(
      {
        get: vi.fn(async (path: string) => {
          if (path === '/relay/latest-block') return { block_height: 100 };
          throw new Error(`unexpected GET ${path}`);
        }),
        post: postSpy,
        network: 'testnet',
      } as never,
      () => session as never,
      provider
    );
    const audio = new File(['a'], 'a.mp3', { type: 'audio/mpeg' });
    const cover = new File(['c'], 'c.webp', { type: 'image/webp' });

    await social.post(
      { text: 'new track', files: [audio, cover], channel: 'music' },
      'p-1'
    );

    expect(provider.upload).toHaveBeenCalledTimes(2);
    const calls = postSpy.mock.calls as unknown as Array<
      [string, { path: string; value: string }]
    >;
    const prepCall = calls.find(([p]) => p === '/compose/prepare/set');
    expect(prepCall).toBeDefined();
    const body = prepCall![1];
    expect(body.path).toBe('post/p-1');
    const stored = JSON.parse(body.value);
    expect(stored.media).toEqual([
      { cid: 'bafy-1', mime: 'audio/mpeg', size: audio.size },
      { cid: 'bafy-2', mime: 'image/webp', size: cover.size },
    ]);
    expect(stored.channel).toBe('music');
    expect(stored.kind).toBe('audio'); // inferKind saw audio/* mime
    expect(stored.files).toBeUndefined();
  });

  it('persists probed dimension hints in the stored post body', async () => {
    probeMock.mockResolvedValue({ width: 1920, height: 1080 });
    const postSpy = vi.fn(async (path: string) => {
      if (path.startsWith('/compose/prepare/')) {
        const calls = postSpy.mock.calls as unknown as Array<
          [string, Record<string, unknown>]
        >;
        const last = calls[calls.length - 1][1];
        return {
          action: { type: 'set', __body: last },
          target_account: 'core.onsocial.testnet',
        };
      }
      if (path === '/relay/delegate') return { txHash: 'tx' };
      throw new Error(`unexpected POST ${path}`);
    });
    const session = {
      signComposeDelegate: vi.fn(async () => ({
        base64: 'BASE64_DELEGATE_BLOB',
        nonce: 1,
      })),
    };
    const provider = makeProvider();
    const social = new SocialModule(
      {
        get: vi.fn(async (path: string) => {
          if (path === '/relay/latest-block') return { block_height: 100 };
          throw new Error(`unexpected GET ${path}`);
        }),
        post: postSpy,
        network: 'testnet',
      } as never,
      () => session as never,
      provider
    );

    await social.post(
      {
        text: 'gm',
        files: [new File(['x'], 'x.png', { type: 'image/png' })],
      },
      'p-2'
    );

    const calls = postSpy.mock.calls as unknown as Array<
      [string, { path: string; value: string }]
    >;
    const prepCall = calls.find(([p]) => p === '/compose/prepare/set');
    const stored = JSON.parse(prepCall![1].value);
    expect(stored.media).toEqual([
      { cid: 'bafy-1', mime: 'image/png', size: 1, width: 1920, height: 1080 },
    ]);
  });
});

function makePostsHarness() {
  const target = 'core.onsocial.testnet';
  const signed: Array<{
    targetContract: string;
    namespaceOwner?: string;
  }> = [];
  const post = vi.fn(async (path: string, body?: unknown) => {
    if (path.startsWith('/compose/prepare/')) {
      return {
        action: { type: 'set', __body: body },
        target_account: target,
      };
    }
    if (path === '/relay/delegate') return { txHash: 'tx' };
    throw new Error(`unexpected POST ${path}`);
  });
  const session = {
    signComposeDelegate: vi.fn(
      async (args: { targetContract: string; targetAccount?: string }) => {
        signed.push({
          targetContract: args.targetContract,
          namespaceOwner: args.targetAccount,
        });
        return { base64: 'BASE64_DELEGATE_BLOB', nonce: 1 };
      }
    ),
  };
  const social = new SocialModule(
    {
      get: vi.fn(async (path: string) => {
        if (path === '/relay/latest-block') return { block_height: 100 };
        throw new Error(`unexpected GET ${path}`);
      }),
      post,
      network: 'testnet',
    } as never,
    () => session as never
  );
  const posts = new PostsModule(social, {} as GroupsModule);
  return { posts, post, signed, target };
}

describe('PostsModule delegated namespace owner (targetAccount)', () => {
  const owner = 'dao.testnet';
  const parent = { author: 'alice.testnet', postId: '42' };

  it('threads targetAccount through create, reply, and quote', async () => {
    const { posts, post, signed, target } = makePostsHarness();

    await posts.create({ text: 'gm' }, 'p-ns', { targetAccount: owner });
    await posts.reply(parent, { text: 're' }, 'r-ns', { targetAccount: owner });
    await posts.quote(parent, { text: 'qt' }, 'q-ns', { targetAccount: owner });

    const prepCalls = (
      post.mock.calls as unknown as Array<[string, { targetAccount: string }]>
    ).filter(([p]) => p === '/compose/prepare/set');
    expect(prepCalls).toHaveLength(3);
    for (const [, body] of prepCalls) {
      expect(body.targetAccount).toBe(target);
      expect(body.targetAccount).not.toBe(owner);
    }
    expect(signed).toHaveLength(3);
    for (const call of signed) {
      expect(call.targetContract).toBe(target);
      expect(call.namespaceOwner).toBe(owner);
    }
  });

  it('keeps default create/reply/quote writes on the session namespace', async () => {
    const { posts, signed, target } = makePostsHarness();

    await posts.create({ text: 'gm' }, 'p-default');
    await posts.reply(parent, { text: 're' }, 'r-default');
    await posts.quote(parent, { text: 'qt' }, 'q-default');

    expect(signed).toHaveLength(3);
    for (const call of signed) {
      expect(call.targetContract).toBe(target);
      expect(call.namespaceOwner).toBeUndefined();
    }
  });
});
