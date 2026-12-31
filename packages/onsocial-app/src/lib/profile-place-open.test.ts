import { describe, expect, it } from 'vitest';
import {
  isProfilePlaceOpenHref,
  profileFaceAccountId,
} from '@/lib/profile-place-open';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

describe('profile place open href', () => {
  it('opens a profile face and skips shelves, posts, and writing hops', () => {
    expect(profileFaceAccountId('/@alice.testnet')).toBe('alice.testnet');
    expect(isProfilePlaceOpenHref('/@alice.testnet')).toBe(true);
    expect(isProfilePlaceOpenHref('/@alice.testnet?from=home')).toBe(true);
    expect(isProfilePlaceOpenHref('/@alice.testnet/writing')).toBe(false);
    expect(isProfilePlaceOpenHref('/@alice.testnet/posts/1')).toBe(false);
    expect(isProfilePlaceOpenHref('/@alice.testnet?shelf=%2Fwriting')).toBe(
      false
    );
    expect(isProfilePlaceOpenHref('/home')).toBe(false);
  });

  it('paints the seeded face from the shared host', () => {
    const host = readFileSync(
      join(here, '../components/portfolio/profile-place-host.tsx'),
      'utf8'
    );
    const face = readFileSync(
      join(here, '../components/portfolio/profile-place-face.tsx'),
      'utf8'
    );
    expect(host).toContain('requestProfilePlaceOpen');
    expect(host).toContain('ProfilePlaceFace');
    expect(face).toContain('PortfolioIdentity');
    expect(face).toContain('reusePaintedAvatar');
    expect(face).toContain('data-signals-seat="reserved"');
  });
});
