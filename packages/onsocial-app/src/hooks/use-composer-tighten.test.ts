// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useComposerTighten } from '@/hooks/use-composer-tighten';

vi.mock('@/contexts/app-transaction-feedback-context', () => ({
  useOptionalAppTransactionFeedback: () => ({ setTxResult: vi.fn() }),
}));

const fetchMock = vi.fn();

describe('useComposerTighten seats', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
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
});
