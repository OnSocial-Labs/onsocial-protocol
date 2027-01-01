import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function read(rel: string): string {
  return readFileSync(join(root, rel), 'utf8');
}

describe('profile cover stays compatible with the shared page-enter animation', () => {
  it('keeps the cover-to-live swap in place with no entrance motion', () => {
    const css = read('app/globals.css');
    const host = read('components/portfolio/profile-place-host.tsx');
    const face = read('components/portfolio/profile-place-face.tsx');
    const live = read('components/portfolio/portfolio-account-face.tsx');
    const identity = read('components/portfolio/portfolio-identity.tsx');

    expect(css).toMatch(
      /\.profile-place-layer \{[^}]*animation:\s*none;[^}]*transition:\s*none;/
    );
    expect(host).toContain('if (!place) return null;');
    expect(host).toContain('className="profile-place-layer"');
    expect(host).toContain('data-profile-place="true"');
    expect(host).toContain('key={place.accountId}');
    expect(host).not.toMatch(
      /OsRouteSettle|startViewTransition|view-transition/
    );
    expect(face).not.toMatch(
      /OsRouteSettle|startViewTransition|view-transition/
    );
    expect(face).toContain('<PortfolioIdentity');
    expect(face).toContain('aboutKnown={aboutKnown}');
    expect(face).toContain('peekOwnerPayoutMarks(liveSeed.accountId)');
    expect(face).not.toContain('() => null');
    expect(live).toContain('<PortfolioIdentity');
    expect(live).not.toContain('<script');
    expect(read('components/theme-init-script.tsx')).toContain(
      'faceMediaRevealScript'
    );
    expect(identity).toContain("'portfolio-avatar'");
    expect(identity).toContain('size="face"');
    expect(identity).toContain('portfolioHandleForMood');
    expect(identity).not.toContain('data-handle-unknown');
    expect(identity).not.toContain("'\\u00a0'");
    expect(css).toMatch(
      /\.portfolio-handle-row \{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*minmax\(0,\s*max-content\)\s*minmax\(0,\s*1fr\);[^}]*width:\s*100%;/
    );
    expect(css).toContain(
      ".portfolio-frame[data-hero-layout='unknown'] .portfolio-identity"
    );
    expect(css).toMatch(
      /\.portfolio-frame\[data-face-media='waiting'\]\s+\.portfolio-avatar:not\(\.is-cached\)\s+img/
    );
    expect(css).toMatch(
      /\.portfolio-frame \.portfolio-avatar\.is-cached img \{[^}]*opacity:\s*1;[^}]*transition:\s*none;/
    );
    expect(css).toMatch(
      /\.portfolio-frame\[data-face-media='late'\][\s\S]*?\.portfolio-profile-banner/
    );
    expect(host).toContain("'data-face-media'");
  });

  it('occludes covered sibling underlays while the profile cover is open', () => {
    const host = read('components/portfolio/profile-place-host.tsx');
    expect(host).toContain('ref={layerRef}');
    expect(host).toContain('node.inert = true');
    expect(host).toContain("node.setAttribute('aria-hidden', 'true')");
    expect(host).toContain("display === 'contents'");
    expect(host).toContain('entry.node.inert = entry.inert');
    expect(host).toContain('childZ > faceZ');
    expect(host).toContain('requestDockReveal()');
    expect(host).toContain('subscribeBrowserPath');
  });

  it('occludes the underlying portfolio OS dock layer while the cover is open', () => {
    const shellRoot = read('components/portfolio/portfolio-shell-root.tsx');
    expect(shellRoot).toContain('subscribeProfilePlace');
    expect(shellRoot).toContain('readProfilePlace');
    expect(shellRoot).toContain(
      'const occludedByProfilePlace = !isCover && Boolean(openProfilePlace);'
    );
    expect(shellRoot).toContain(
      'aria-hidden={occludedByProfilePlace || undefined}'
    );
    expect(shellRoot).toContain('inert={occludedByProfilePlace}');
  });
});
