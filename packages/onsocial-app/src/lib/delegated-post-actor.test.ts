import { describe, expect, it } from 'vitest';
import { delegatedPostActorId } from '@/lib/delegated-post-actor';

describe('delegatedPostActorId', () => {
  it('returns the actor when a different account signed the post', () => {
    expect(delegatedPostActorId('pat.delegate.testnet', 'alice.testnet')).toBe(
      'pat.delegate.testnet'
    );
  });

  it('omits self-written, missing, null, and blank actor ids', () => {
    expect(delegatedPostActorId('alice.testnet', 'alice.testnet')).toBeNull();
    expect(delegatedPostActorId('alice', 'alice.testnet')).toBeNull();
    expect(delegatedPostActorId(undefined, 'alice.testnet')).toBeNull();
    expect(delegatedPostActorId(null, 'alice.testnet')).toBeNull();
    expect(delegatedPostActorId('', 'alice.testnet')).toBeNull();
    expect(delegatedPostActorId('   ', 'alice.testnet')).toBeNull();
  });
});
