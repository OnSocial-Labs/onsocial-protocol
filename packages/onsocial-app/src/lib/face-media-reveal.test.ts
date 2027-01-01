/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { faceMediaRevealScript } from '@/lib/face-media-reveal';

afterEach(() => {
  document.documentElement.removeAttribute('data-face-media-boot');
  document.body.innerHTML = '';
});

describe('face media reveal', () => {
  it('marks a decoded hero ready without a script tag in the face', () => {
    document.body.innerHTML = `
      <main class="portfolio-frame" data-page-account="alice.near">
        <img class="portfolio-profile-banner" />
        <span class="portfolio-avatar"><img /></span>
      </main>
    `;
    const hero = document.querySelector('.portfolio-profile-banner');
    const avatar = document.querySelector('.portfolio-avatar img');
    if (!(hero instanceof HTMLImageElement) || !(avatar instanceof HTMLImageElement)) {
      throw new Error('expected face images');
    }
    Object.defineProperty(hero, 'complete', { value: true });
    Object.defineProperty(hero, 'naturalWidth', { value: 40 });
    Object.defineProperty(avatar, 'complete', { value: true });
    Object.defineProperty(avatar, 'naturalWidth', { value: 40 });

    new Function(faceMediaRevealScript)();

    expect(hero.classList.contains('is-decoded')).toBe(true);
    expect(
      document.querySelector('.portfolio-frame')?.getAttribute('data-face-media')
    ).toBe('ready');
  });
});
