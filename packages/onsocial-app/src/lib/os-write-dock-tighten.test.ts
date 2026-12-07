import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  WRITE_DOCK_TIGHTEN_ARIA,
  WRITE_DOCK_TIGHTEN_REVERT_ARIA,
  readTightenText,
  requestTightenDraft,
  writeDockShowTighten,
  writeDockTightenAriaLabel,
  writeDockTightenClearsOnEdit,
} from '@/lib/os-write-dock-tighten';
import { POST_TEXT_MAX_LENGTH } from '@/lib/post-display';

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
  it('flips between tighten and revert', () => {
    expect(writeDockTightenAriaLabel('ready')).toBe(WRITE_DOCK_TIGHTEN_ARIA);
    expect(writeDockTightenAriaLabel('pending')).toBe(WRITE_DOCK_TIGHTEN_ARIA);
    expect(writeDockTightenAriaLabel('applied')).toBe(
      WRITE_DOCK_TIGHTEN_REVERT_ARIA
    );
  });
});

describe('writeDockTightenClearsOnEdit', () => {
  it('clears only after an applied pass changes', () => {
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
        phase: 'ready',
        previousText: 'a',
        nextText: 'b',
      })
    ).toBe(false);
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
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts to the tighten proxy and returns text', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      expect(init?.method).toBe('POST');
      expect(init?.body).toBe(JSON.stringify({ text: 'Ship Friday.' }));
      const headers = init?.headers as Record<string, string> | undefined;
      expect(headers?.['X-OnSocial-Viewer']).toBe('alice.near');
      return {
        ok: true,
        json: async () => ({ text: 'Ship on Friday.' }),
      } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await requestTightenDraft(
      'Ship Friday.',
      new AbortController().signal,
      'alice.near'
    );
    expect(result).toEqual({ ok: true, text: 'Ship on Friday.' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/onapi/summaries/tighten',
      expect.any(Object)
    );
  });

  it('maps hard fails to ok false', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        json: async () => ({ error: 'nope' }),
      }))
    );
    const result = await requestTightenDraft(
      'Ship Friday.',
      new AbortController().signal
    );
    expect(result).toEqual({ ok: false });
  });
});
