import { describe, expect, it } from 'vitest';
import {
  APP_ACCESS_COPY,
  appAccessAttentionNeeded,
  appAccessMenuHint,
} from '@/lib/app-access-copy';

describe('appAccessAttentionNeeded', () => {
  it('needs attention when the live session is missing', () => {
    expect(appAccessAttentionNeeded(false, null)).toBe(true);
    expect(appAccessAttentionNeeded(false, 'active')).toBe(true);
  });

  it('needs attention when metadata is missing or expired', () => {
    expect(appAccessAttentionNeeded(true, 'missing')).toBe(true);
    expect(appAccessAttentionNeeded(true, 'expired')).toBe(true);
  });

  it('is calm when access is active and the session is live', () => {
    expect(appAccessAttentionNeeded(true, 'active')).toBe(false);
    expect(appAccessAttentionNeeded(true, null)).toBe(false);
  });
});

describe('appAccessMenuHint', () => {
  it('uses attention copy when access is needed', () => {
    expect(appAccessMenuHint(true)).toBe(APP_ACCESS_COPY.menuAttention);
  });

  it('uses calm copy when access is active', () => {
    expect(appAccessMenuHint(false)).toBe(APP_ACCESS_COPY.menuCalm);
  });
});

describe('APP_ACCESS_COPY', () => {
  it('uses an umbrella benefit instead of an exhaustive verb list', () => {
    expect(APP_ACCESS_COPY.active).toMatch(/wallet prompt each time/i);
    expect(APP_ACCESS_COPY.active).not.toMatch(/post, stand, and collect/i);
  });

  it('names examples on missing with an and-more guard', () => {
    expect(APP_ACCESS_COPY.missing).toMatch(/and more/i);
    expect(APP_ACCESS_COPY.missing).toMatch(/buy tickets/i);
  });

  it('keeps menu calm aligned with the active sheet line', () => {
    expect(APP_ACCESS_COPY.menuCalm).toBe(APP_ACCESS_COPY.active);
  });

  it('routes session errors to App access in Account', () => {
    expect(APP_ACCESS_COPY.sessionRequired).toMatch(/App access in Account/i);
    expect(APP_ACCESS_COPY.gatewaySessionRequired).toMatch(
      /App access in Account/i
    );
    expect(APP_ACCESS_COPY.sessionKeyNotOnChainYet).toMatch(
      /App access/i
    );
  });

  it('shares the Allow access label with Show pass', () => {
    expect(APP_ACCESS_COPY.allowAccessLabel).toBe('Allow access');
  });

  it('keeps AddKey pending toast aligned with active access copy', () => {
    expect(APP_ACCESS_COPY.walletAddKeyToast).toBe(
      'One more wallet step—day-to-day use without a prompt each time.'
    );
    expect(APP_ACCESS_COPY.walletAddKeyToast).toMatch(/day-to-day/i);
    expect(APP_ACCESS_COPY.walletAddKeyToast).not.toMatch(/SOCIAL rewards/i);
    expect(APP_ACCESS_COPY.walletAddKeyToast).not.toMatch(/posts and/i);
  });
});