import { describe, expect, it, vi } from 'vitest';
import { GuildWriteAccessError } from '@/features/home/assert-can-reply-to-guild-post';
import { APP_ACCESS_COPY } from '@/lib/app-access-copy';
import {
  composeFailureCopy,
  composeFailureFeedback,
  watchThreadFailures,
  withComposeFailures,
  type DescribeTxFailure,
} from '@/lib/compose-failure';
import { txToastError, txToastInfo } from '@/lib/transaction-toast-copy';

function failure(message: string, fields: Record<string, unknown>) {
  return Object.assign(new Error(message), fields);
}

type Tracked = { failureMessage: string; describeFailure?: DescribeTxFailure };

describe('compose failures', () => {
  it('hides raw errors behind the action line', () => {
    expect(composeFailureFeedback(new Error('HTTP 500'), 'reply')).toEqual({
      type: 'error',
      msg: txToastError.replyFailed,
    });
    expect(composeFailureFeedback(new Error('boom'), 'repost')?.msg).toBe(
      txToastError.repostFailed
    );
    expect(composeFailureFeedback(new Error('boom'), 'unrepost')?.msg).toBe(
      txToastError.unrepostFailed
    );
  });

  it('keeps reasons the viewer can act on', () => {
    const copy = (cause: unknown) => composeFailureCopy(cause, 'fallback');
    expect(copy(failure('x', { code: 'SESSION_REQUIRED' }))).toBe(
      APP_ACCESS_COPY.sessionRequired
    );
    expect(
      copy(
        failure('x', {
          code: 'NEEDS_WALLET_CONFIRMATION',
          reason: 'session_expired',
        })
      )
    ).toBe(txToastError.composeAccessExpired);
    expect(copy(failure('x', { status: 429 }))).toBe(
      txToastError.composeRateLimited
    );
    expect(
      copy(failure('Relay failed', { details: 'Required: 9, available: 1' }))
    ).toBe(txToastError.composeNoStorage);
    expect(copy('Smart contract panicked: Contract is read-only')).toBe(
      txToastError.composeReadOnly
    );
    expect(copy('Permission denied: post')).toBe(
      txToastError.composeNoPermission
    );
  });

  it('words a guild refusal for the reply', () => {
    const refusal = new GuildWriteAccessError(txToastInfo.guildJoinToEngage);
    expect(composeFailureFeedback(refusal, 'reply')?.msg).toBe(
      txToastInfo.guildJoinToReply
    );
    expect(composeFailureFeedback(refusal, 'quote')?.msg).toBe(
      txToastInfo.guildJoinToEngage
    );
  });

  it('says nothing when the viewer cancels', () => {
    expect(
      composeFailureFeedback(new Error('User rejected the request'), 'post')
    ).toBeNull();
  });

  it('warns before a resend when confirmation is slow', async () => {
    const track = vi.fn(async (_input: Tracked) => false);
    await withComposeFailures(track)({
      failureMessage: txToastError.quoteFailed,
    });
    const describeFailure = track.mock.calls[0]![0].describeFailure!;
    expect(describeFailure(new Error('Timed out'), true)).toBe(
      txToastError.composeUnconfirmed
    );
    expect(describeFailure('Exceeded the prepaid gas', false)).toBe(
      txToastError.quoteFailed
    );
  });

  it('remembers why a silent thread step failed', async () => {
    const track = vi.fn(async (input: Tracked) => {
      input.describeFailure?.(new Error('Timed out'), true);
      return false;
    });
    const steps = watchThreadFailures(track, txToastError.postFailed);
    expect(steps.reason()).toBe(txToastError.postFailed);
    await withComposeFailures(steps.track)({
      failureMessage: txToastError.replyFailed,
    });
    expect(steps.reason()).toBe(txToastError.composeUnconfirmed);
    steps.caught(new Error('User rejected'));
    expect(steps.reason()).toBeNull();
  });
});
