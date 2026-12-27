// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) =>
    createElement('a', { href }, children),
}));

import { PostActorAttribution } from '@/components/portfolio/post-actor-attribution';

describe('PostActorAttribution', () => {
  afterEach(() => {
    cleanup();
  });

  it('links Signed by @actor to that profile and is not nested in another anchor', () => {
    const { container } = render(
      createElement(PostActorAttribution, {
        actorId: 'pat.delegate.testnet',
        className: 'post-card-detail-actor',
      })
    );
    expect(screen.getByText(/Signed by/)).toBeTruthy();
    const link = screen.getByRole('link', { name: '@pat.delegate.testnet' });
    expect(link.getAttribute('href')).toBe('/@pat.delegate.testnet');
    expect(container.querySelector('a a')).toBeNull();
    expect(container.querySelector('.post-card-detail-actor')).toBeTruthy();
  });
});
