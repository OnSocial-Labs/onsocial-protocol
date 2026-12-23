// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LYRICS_FILE_MAX_BYTES,
  trackLyricsText,
  useTrackLyrics,
} from './use-track-lyrics';

function textResponse(body: string, status = 200) {
  return new Response(body, { status });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useTrackLyrics', () => {
  it('uses inline text without fetching', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() =>
      useTrackLyrics({ lyrics: 'old verse' })
    );
    expect(result.current.state).toEqual({
      status: 'ready',
      text: 'old verse',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is none for a track without lyrics', () => {
    const { result } = renderHook(() => useTrackLyrics({}));
    expect(result.current.state).toEqual({ status: 'none' });
  });

  it('fetches the pinned file once through the same-origin proxy', async () => {
    const cid = 'bafkreifetchonceaaaaaaaaaaaaaaaaa';
    const fetchMock = vi.fn(async () => textResponse('line one\r\nline two\n'));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useTrackLyrics({ lyricsCid: cid }));
    expect(result.current.state.status).toBe('loading');
    await waitFor(() =>
      expect(result.current.state).toEqual({
        status: 'ready',
        text: 'line one\nline two',
      })
    );
    expect(fetchMock).toHaveBeenCalledWith(`/api/ipfs/${cid}`);
    renderHook(() => useTrackLyrics({ lyricsCid: cid }));
    expect(await trackLyricsText({ lyricsCid: cid })).toBe(
      'line one\nline two'
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows an error and retries on demand', async () => {
    const cid = 'bafkreiretryaaaaaaaaaaaaaaaaaaaaa';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(textResponse('gone', 404))
      .mockResolvedValueOnce(textResponse('back again'));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useTrackLyrics({ lyricsCid: cid }));
    await waitFor(() => expect(result.current.state.status).toBe('error'));
    act(() => result.current.retry());
    await waitFor(() =>
      expect(result.current.state).toEqual({
        status: 'ready',
        text: 'back again',
      })
    );
  });

  it('refuses a file that is not text', async () => {
    const cid = 'bafkreinottextaaaaaaaaaaaaaaaaaaa';
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<svg/>', {
            headers: { 'content-type': 'image/svg+xml' },
          })
      )
    );
    const { result } = renderHook(() => useTrackLyrics({ lyricsCid: cid }));
    await waitFor(() => expect(result.current.state.status).toBe('error'));
  });

  it('stops reading past the size cap', async () => {
    const cid = 'bafkreitoolargeaaaaaaaaaaaaaaaaaa';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => textResponse('a'.repeat(LYRICS_FILE_MAX_BYTES + 1)))
    );
    await expect(trackLyricsText({ lyricsCid: cid })).rejects.toThrow(
      'Lyrics too large'
    );
  });
});
