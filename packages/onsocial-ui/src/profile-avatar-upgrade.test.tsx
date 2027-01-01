/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfileAvatar } from './profile-avatar.js';
import {
  clearProfileAvatarCacheForTests,
  markProfileAvatarSrcLoaded,
} from './profile-avatar-cache.js';

const CDN = 'https://cdn.testnet.onsocial.id';
const CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';
const ORIGINAL = `${CDN}/ipfs/${CID}`;
const LIST = `${CDN}/img/128/ipfs/${CID}`;
const FACE = `${CDN}/img/384/ipfs/${CID}`;

afterEach(() => {
  cleanup();
  clearProfileAvatarCacheForTests();
  vi.unstubAllGlobals();
});

function avatarImg(container: HTMLElement): HTMLImageElement {
  const img = container.querySelector('img.profile-avatar__img');
  if (!(img instanceof HTMLImageElement)) {
    throw new Error('expected one avatar image');
  }
  return img;
}

describe('ProfileAvatar cache and upgrade', () => {
  it('does not treat a loaded 384 as a hit for a list 128', () => {
    markProfileAvatarSrcLoaded(FACE);
    const { container } = render(
      <ProfileAvatar src={ORIGINAL} fallbackInitial="Ada" />
    );
    const seat = container.querySelector('.profile-avatar');
    expect(seat?.classList.contains('is-cached')).toBe(false);
    expect(container.querySelector('.profile-avatar__shimmer')).not.toBeNull();
    expect(avatarImg(container).getAttribute('src')).toBe(LIST);
  });

  it('paints a cached list 128 on the face, then swaps one node after decode', async () => {
    markProfileAvatarSrcLoaded(LIST);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    class HeldImage {
      decoding = 'async';
      src = '';
      decode() {
        return held;
      }
    }
    vi.stubGlobal('Image', HeldImage);

    const { container } = render(
      <ProfileAvatar
        src={ORIGINAL}
        fallbackInitial="Ada"
        size="face"
        rung="face"
        priority="eager"
      />
    );
    expect(container.querySelectorAll('img.profile-avatar__img')).toHaveLength(
      1
    );
    const beforeNode = avatarImg(container);
    expect(beforeNode.getAttribute('src')).toBe(LIST);
    expect(
      container
        .querySelector('.profile-avatar')
        ?.classList.contains('is-cached')
    ).toBe(true);
    expect(container.querySelector('.profile-avatar__shimmer')).toBeNull();

    release();
    await waitFor(() => {
      expect(avatarImg(container).getAttribute('src')).toBe(FACE);
    });
    expect(container.querySelectorAll('img.profile-avatar__img')).toHaveLength(
      1
    );
    expect(avatarImg(container)).toBe(beforeNode);
  });

  it('falls back when the reused list image errors', async () => {
    markProfileAvatarSrcLoaded(LIST);
    class HeldImage {
      decoding = 'async';
      src = '';
      decode() {
        return new Promise(() => {});
      }
    }
    vi.stubGlobal('Image', HeldImage);

    const { container } = render(
      <ProfileAvatar
        src={ORIGINAL}
        fallbackInitial="Ada"
        size="face"
        rung="face"
      />
    );
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const img = container.querySelector('img.profile-avatar__img');
      if (!(img instanceof HTMLImageElement)) break;
      fireEvent.error(img);
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    await waitFor(() => {
      expect(
        container.querySelector('.profile-avatar__initial')?.textContent
      ).toBe('A');
    });
    expect(container.querySelector('img.profile-avatar__img')).toBeNull();
  });
});
