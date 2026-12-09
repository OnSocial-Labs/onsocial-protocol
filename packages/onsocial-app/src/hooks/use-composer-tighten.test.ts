// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useComposerTighten } from '@/hooks/use-composer-tighten';
import { txToastSuccess } from '@/lib/transaction-toast-copy';

const setTxResult = vi.fn();

vi.mock('@/contexts/app-transaction-feedback-context', () => ({
  useOptionalAppTransactionFeedback: () => ({ setTxResult }),
}));

const fetchMock = vi.fn();

describe('useComposerTighten seats', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    setTxResult.mockReset();
  });

  it('keeps a revert buffer per resetKey seat', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ text: 'tight a' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    let textA = 'draft a';
    let textB = 'draft b';
    let seat = 'beat-1';
    const applyA = vi.fn((next: string) => {
      textA = next;
    });
    const applyB = vi.fn((next: string) => {
      textB = next;
    });

    const { result, rerender } = renderHook(
      ({ key, text, apply }) =>
        useComposerTighten({
          text,
          applyText: apply,
          resetKey: key,
          viewerAccountId: 'alice.near',
        }),
      {
        initialProps: {
          key: seat,
          text: textA,
          apply: applyA,
        },
      }
    );

    await act(async () => {
      result.current.onToggle();
    });
    await waitFor(() => {
      expect(applyA).toHaveBeenCalledWith('tight a');
      expect(result.current.phase).toBe('applied');
    });

    seat = 'beat-2';
    rerender({ key: seat, text: textB, apply: applyB });
    expect(result.current.phase).toBe('ready');

    seat = 'beat-1';
    textA = 'tight a';
    rerender({ key: seat, text: textA, apply: applyA });
    expect(result.current.phase).toBe('applied');

    await act(async () => {
      result.current.onToggle();
    });
    expect(applyA).toHaveBeenCalledWith('draft a');
    expect(result.current.phase).toBe('ready');
  });

  it('stays ready and toasts when the craft pass returns the same text', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ text: 'already tight' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    let text = 'already tight';
    const apply = vi.fn((next: string) => {
      text = next;
    });

    const { result } = renderHook(() =>
      useComposerTighten({
        text,
        applyText: apply,
        resetKey: 'solo',
        viewerAccountId: 'alice.near',
      })
    );

    await act(async () => {
      result.current.onToggle();
    });
    await waitFor(() => {
      expect(result.current.busy).toBe(false);
    });
    expect(result.current.phase).toBe('ready');
    expect(apply).not.toHaveBeenCalled();
    expect(text).toBe('already tight');
    expect(setTxResult).toHaveBeenCalledWith({
      type: 'success',
      msg: txToastSuccess.writeDockTightenAlreadyTight,
    });
  });

  it('crafts sharpen with the mode body and already-sharp toast', async () => {
    let resolveFetch: (value: {
      ok: boolean;
      json: () => Promise<{ text: string }>;
    }) => void = () => {};
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const apply = vi.fn();
    const { result } = renderHook(() =>
      useComposerTighten({
        text: 'already sharp',
        applyText: apply,
        resetKey: 'sharp',
      })
    );

    await act(async () => {
      result.current.onCraft('sharpen');
    });
    expect(result.current.busy).toBe(true);
    expect(result.current.pendingMode).toBe('sharpen');

    await act(async () => {
      resolveFetch({
        ok: true,
        json: async () => ({ text: 'already sharp' }),
      });
    });
    await waitFor(() => {
      expect(result.current.busy).toBe(false);
    });
    expect(result.current.pendingMode).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/onapi/summaries/tighten',
      expect.objectContaining({
        body: JSON.stringify({ text: 'already sharp', mode: 'sharpen' }),
      })
    );
    expect(apply).not.toHaveBeenCalled();
    expect(setTxResult).toHaveBeenCalledWith({
      type: 'success',
      msg: txToastSuccess.writeDockSharpenAlreadySharp,
    });
  });

  it('crafts clarify with the mode body and already-clear toast', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ text: 'already clear' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const apply = vi.fn();
    const { result } = renderHook(() =>
      useComposerTighten({
        text: 'already clear',
        applyText: apply,
        resetKey: 'clear',
      })
    );

    await act(async () => {
      result.current.onCraft('clarify');
    });
    await waitFor(() => {
      expect(result.current.busy).toBe(false);
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/onapi/summaries/tighten',
      expect.objectContaining({
        body: JSON.stringify({ text: 'already clear', mode: 'clarify' }),
      })
    );
    expect(apply).not.toHaveBeenCalled();
    expect(setTxResult).toHaveBeenCalledWith({
      type: 'success',
      msg: txToastSuccess.writeDockClarifyAlreadyClear,
    });
  });

  it('cancels an in-flight craft when the draft is edited', async () => {
    let resolveFetch: (value: {
      ok: boolean;
      json: () => Promise<{ text: string }>;
    }) => void = () => {};
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const apply = vi.fn();
    const { result } = renderHook(() =>
      useComposerTighten({
        text: 'draft pending',
        applyText: apply,
        resetKey: 'edit-cancel',
      })
    );

    await act(async () => {
      result.current.onCraft('tighten');
    });
    expect(result.current.busy).toBe(true);

    await act(async () => {
      result.current.onTextChange('draft pending', 'draft pending edited');
    });
    expect(result.current.busy).toBe(false);
    expect(result.current.phase).toBe('ready');

    await act(async () => {
      resolveFetch({
        ok: true,
        json: async () => ({ text: 'should not land' }),
      });
    });
    expect(apply).not.toHaveBeenCalled();
    expect(result.current.phase).toBe('ready');
  });
});
