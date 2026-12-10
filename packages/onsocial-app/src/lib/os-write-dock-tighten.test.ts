import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WRITE_DOCK_CLARIFY_ARIA,
  WRITE_DOCK_CLARIFYING_LIVE,
  WRITE_DOCK_CRAFT_MORE_ARIA,
  WRITE_DOCK_SHARPEN_ARIA,
  WRITE_DOCK_SHARPENING_LIVE,
  WRITE_DOCK_TIGHTEN_ARIA,
  WRITE_DOCK_TIGHTEN_REVERT_ARIA,
  WRITE_DOCK_TIGHTENING_LIVE,
  readTightenText,
  requestTightenDraft,
  writeDockCraftFailedCopy,
  writeDockCraftModeLabel,
  writeDockCraftPendingLive,
  writeDockCraftUnchangedCopy,
  writeDockShowTighten,
  writeDockTightenAriaLabel,
  writeDockTightenClearsOnEdit,
  writeDockTightenUnchanged,
} from '@/lib/os-write-dock-tighten';
import { txToastError, txToastSuccess } from '@/lib/transaction-toast-copy';
import { POST_TEXT_MAX_LENGTH } from '@/lib/post-display';

const { ensureAppGatewayAuthMock, cachedSession } = vi.hoisted(() => ({
  ensureAppGatewayAuthMock: vi.fn(async (_input: unknown): Promise<string> => {
    throw new Error('no session');
  }),
  cachedSession: {
    current: null as null | {
      key: { publicKey: string; sign: () => Promise<Uint8Array> };
    },
  },
}));

vi.mock('@/lib/app-gateway-auth', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/app-gateway-auth')>();
  return {
    ...actual,
    ensureAppGatewayAuth: (
      input: Parameters<typeof actual.ensureAppGatewayAuth>[0]
    ) => ensureAppGatewayAuthMock(input),
  };
});

vi.mock('@/lib/app-social-session-cache', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/app-social-session-cache')>();
  return {
    ...actual,
    getCachedAppSocialSession: (accountId: string) =>
      cachedSession.current ?? actual.getCachedAppSocialSession(accountId),
  };
});

describe('writeDockShowTighten', () => {
  it('shows for trimmed draft text only', () => {
    expect(writeDockShowTighten('hi')).toBe(true);
    expect(writeDockShowTighten('  hi  ')).toBe(true);
    expect(writeDockShowTighten('')).toBe(false);
    expect(writeDockShowTighten('   ')).toBe(false);
    expect(writeDockShowTighten('hi', true)).toBe(false);
    expect(writeDockShowTighten('x'.repeat(POST_TEXT_MAX_LENGTH + 1))).toBe(
      false
    );
  });
});

describe('writeDockTightenAriaLabel', () => {
  it('flips between craft menu, pending mode, and revert', () => {
    expect(writeDockTightenAriaLabel('ready')).toBe(WRITE_DOCK_CRAFT_MORE_ARIA);
    expect(writeDockTightenAriaLabel('pending')).toBe(
      WRITE_DOCK_TIGHTENING_LIVE
    );
    expect(writeDockTightenAriaLabel('pending', 'sharpen')).toBe(
      WRITE_DOCK_SHARPENING_LIVE
    );
    expect(writeDockTightenAriaLabel('pending', 'clarify')).toBe(
      WRITE_DOCK_CLARIFYING_LIVE
    );
    expect(writeDockTightenAriaLabel('applied')).toBe(
      WRITE_DOCK_TIGHTEN_REVERT_ARIA
    );
  });
});

describe('writeDockCraftModeLabel', () => {
  it('labels tighten, sharpen, and clarify', () => {
    expect(writeDockCraftModeLabel('tighten')).toBe(WRITE_DOCK_TIGHTEN_ARIA);
    expect(writeDockCraftModeLabel('sharpen')).toBe(WRITE_DOCK_SHARPEN_ARIA);
    expect(writeDockCraftModeLabel('clarify')).toBe(WRITE_DOCK_CLARIFY_ARIA);
  });
});

describe('writeDockCraftPendingLive', () => {
  it('names the in-flight craft', () => {
    expect(writeDockCraftPendingLive('tighten')).toBe(
      WRITE_DOCK_TIGHTENING_LIVE
    );
    expect(writeDockCraftPendingLive('sharpen')).toBe(
      WRITE_DOCK_SHARPENING_LIVE
    );
    expect(writeDockCraftPendingLive('clarify')).toBe(
      WRITE_DOCK_CLARIFYING_LIVE
    );
  });
});

describe('writeDockCraft toast copy', () => {
  it('matches the shared toast map', () => {
    expect(writeDockCraftFailedCopy('tighten')).toBe(
      txToastError.writeDockTightenFailed
    );
    expect(writeDockCraftFailedCopy('sharpen')).toBe(
      txToastError.writeDockSharpenFailed
    );
    expect(writeDockCraftFailedCopy('clarify')).toBe(
      txToastError.writeDockClarifyFailed
    );
    expect(writeDockCraftUnchangedCopy('tighten')).toBe(
      txToastSuccess.writeDockTightenAlreadyTight
    );
    expect(writeDockCraftUnchangedCopy('sharpen')).toBe(
      txToastSuccess.writeDockSharpenAlreadySharp
    );
    expect(writeDockCraftUnchangedCopy('clarify')).toBe(
      txToastSuccess.writeDockClarifyAlreadyClear
    );
  });
});

describe('writeDockTightenClearsOnEdit', () => {
  it('clears on edit while pending or after an applied pass', () => {
    expect(
      writeDockTightenClearsOnEdit({
        phase: 'applied',
        previousText: 'a',
        nextText: 'b',
      })
    ).toBe(true);
    expect(
      writeDockTightenClearsOnEdit({
        phase: 'applied',
        previousText: 'a',
        nextText: 'a',
      })
    ).toBe(false);
    expect(
      writeDockTightenClearsOnEdit({
        phase: 'pending',
        previousText: 'a',
        nextText: 'b',
      })
    ).toBe(true);
    expect(
      writeDockTightenClearsOnEdit({
        phase: 'pending',
        previousText: 'a',
        nextText: 'a',
      })
    ).toBe(false);
    expect(
      writeDockTightenClearsOnEdit({
        phase: 'ready',
        previousText: 'a',
        nextText: 'b',
      })
    ).toBe(false);
  });
});

describe('writeDockTightenUnchanged', () => {
  it('treats trimmed-equal drafts as unchanged', () => {
    expect(writeDockTightenUnchanged('Ship Friday.', 'Ship Friday.')).toBe(
      true
    );
    expect(writeDockTightenUnchanged('  Ship Friday.  ', 'Ship Friday.')).toBe(
      true
    );
    expect(writeDockTightenUnchanged('Ship Friday.', 'Ship on Friday.')).toBe(
      false
    );
  });
});

describe('readTightenText', () => {
  it('accepts a polished body', () => {
    expect(readTightenText({ text: '  Ship Friday.  ' })).toBe('Ship Friday.');
    expect(readTightenText({ text: '' })).toBeNull();
    expect(readTightenText({})).toBeNull();
  });
});

describe('requestTightenDraft', () => {
  beforeEach(() => {
    cachedSession.current = null;
    ensureAppGatewayAuthMock.mockReset();
    ensureAppGatewayAuthMock.mockImplementation(async () => {
      throw new Error('no session');
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts to the tighten proxy and returns text', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ text: 'Ship Friday.' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const result = await requestTightenDraft(
      'Ship Friday.',
      controller.signal,
      'alice.near'
    );
    expect(result).toEqual({ ok: true, text: 'Ship Friday.' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/onapi/summaries/tighten',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ text: 'Ship Friday.', mode: 'tighten' }),
      })
    );
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(init.headers).not.toHaveProperty('X-OnSocial-Viewer');
    expect(init.headers).not.toHaveProperty('Authorization');
    expect(ensureAppGatewayAuthMock).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'alice.near',
        allowWalletFallback: false,
      })
    );
  });

  it('sends a silent viewer JWT and never the account header', async () => {
    const session = {
      key: {
        publicKey: 'ed25519:abc',
        sign: async () => new Uint8Array(64),
      },
    };
    cachedSession.current = session;
    const order: string[] = [];
    ensureAppGatewayAuthMock.mockImplementation(async () => {
      order.push('auth');
      return 'signed.jwt.token';
    });
    const fetchMock = vi.fn(async () => {
      order.push('fetch');
      return {
        ok: true,
        json: async () => ({ text: 'Ship Friday.' }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await requestTightenDraft(
      'Ship Friday.',
      new AbortController().signal,
      'alice.near'
    );
    expect(result).toEqual({ ok: true, text: 'Ship Friday.' });
    expect(order).toEqual(['auth', 'fetch']);
    expect(ensureAppGatewayAuthMock).toHaveBeenCalledWith({
      accountId: 'alice.near',
      session,
      allowWalletFallback: false,
    });
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer signed.jwt.token',
    });
    expect(init.headers).not.toHaveProperty('X-OnSocial-Viewer');
  });

  it('posts sharpen mode when requested', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ text: 'Ship Friday.' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    await requestTightenDraft(
      'Ship Friday.',
      controller.signal,
      'alice.near',
      'sharpen'
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/onapi/summaries/tighten',
      expect.objectContaining({
        body: JSON.stringify({ text: 'Ship Friday.', mode: 'sharpen' }),
      })
    );
  });

  it('posts clarify mode when requested', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ text: 'Ship Friday.' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    await requestTightenDraft(
      'Ship Friday.',
      controller.signal,
      'alice.near',
      'clarify'
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/onapi/summaries/tighten',
      expect.objectContaining({
        body: JSON.stringify({ text: 'Ship Friday.', mode: 'clarify' }),
      })
    );
  });

  it('maps network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    const result = await requestTightenDraft(
      'Ship Friday.',
      new AbortController().signal
    );
    expect(result).toEqual({ ok: false });
  });
});
