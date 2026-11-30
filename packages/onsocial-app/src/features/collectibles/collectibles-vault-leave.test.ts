import { describe, expect, it } from 'vitest';
import {
  isPortfolioVaultHref,
  portfolioCollectionDrawerPath,
  peekVaultPlaceHold,
  portfolioVaultLeaveHref,
  setVaultPlaceHold,
  vaultBackPopsHeldDrop,
} from '@/features/collectibles/collectibles-vault-leave';

describe('portfolio vault leave', () => {
  const drawer = portfolioCollectionDrawerPath('ada.near');

  it('returns to that face’s Collectibles drawer', () => {
    expect(portfolioCollectionDrawerPath('Ada.near')).toBe(
      '/@Ada.near?tab=collection'
    );
  });

  it('recognizes this vault path with or without a trailing slash', () => {
    expect(isPortfolioVaultHref('ada.near', '/@ada.near/collectibles')).toBe(
      true
    );
    expect(isPortfolioVaultHref('ada.near', '/@ada.near/collectibles/')).toBe(
      true
    );
    expect(
      isPortfolioVaultHref('ada.near', '/@ada.near/collectibles?kind=audio')
    ).toBe(true);
    expect(isPortfolioVaultHref('ada.near', '/@them.near/collectibles')).toBe(
      false
    );
    expect(isPortfolioVaultHref('ada.near', drawer)).toBe(false);
  });

  it('leaves to Drops or Home when that screen opened the vault', () => {
    expect(
      portfolioVaultLeaveHref(
        'ada.near',
        ['/home', '/drops', '/@ada.near/collectibles'],
        drawer
      )
    ).toBe('/drops');
    expect(
      portfolioVaultLeaveHref(
        'ada.near',
        ['/home', '/@ada.near/collectibles'],
        drawer
      )
    ).toBe('/home');
  });

  it('leaves to the Collectibles drawer when that opened the vault', () => {
    expect(
      portfolioVaultLeaveHref(
        'ada.near',
        ['/@ada.near?tab=collection', '/@ada.near/collectibles'],
        drawer
      )
    ).toBe('/@ada.near?tab=collection');
  });

  it('returns to another face that opened this vault', () => {
    expect(
      portfolioVaultLeaveHref(
        'you.near',
        ['/@them.near?tab=collection', '/@you.near/collectibles'],
        portfolioCollectionDrawerPath('you.near')
      )
    ).toBe('/@them.near?tab=collection');
    expect(
      portfolioVaultLeaveHref(
        'you.near',
        ['/@them.near', '/@you.near/collectibles'],
        portfolioCollectionDrawerPath('you.near')
      )
    ).toBe('/@them.near');
  });

  it('skips place overlays and a repeated vault after Open Collectibles', () => {
    expect(
      portfolioVaultLeaveHref(
        'ada.near',
        [
          '/home',
          '/drops',
          '/@ada.near/collectibles',
          '/collection/gate-pass',
          '/@ada.near/collectibles',
        ],
        drawer
      )
    ).toBe('/drops');
  });

  it('cold-opens to the drawer fallback', () => {
    expect(portfolioVaultLeaveHref('ada.near', [], drawer)).toBe(drawer);
    expect(
      portfolioVaultLeaveHref('ada.near', ['/@ada.near/collectibles'], drawer)
    ).toBe(drawer);
    expect(portfolioVaultLeaveHref(null, ['/drops'], drawer)).toBe('/drops');
  });

  it('skips OS /collectibles so launcher Back does not bounce into the vault', () => {
    expect(
      portfolioVaultLeaveHref(
        'ada.near',
        ['/home', '/collectibles', '/@ada.near/collectibles'],
        drawer
      )
    ).toBe('/home');
    expect(
      portfolioVaultLeaveHref(
        'ada.near',
        ['/collectibles?kind=audio', '/@ada.near/collectibles'],
        drawer
      )
    ).toBe(drawer);
    // Signed-out vault fallback is Home — a lone OS entry must not win.
    expect(portfolioVaultLeaveHref(null, ['/collectibles'], '/home')).toBe(
      '/home'
    );
    // Play is a real leave, not the OS entry hop.
    expect(
      portfolioVaultLeaveHref(
        'ada.near',
        ['/collectibles/play?play=night', '/@ada.near/collectibles'],
        drawer
      )
    ).toBe('/collectibles/play?play=night');
  });

  it('pops Back only while this vault is holding the drop', () => {
    setVaultPlaceHold('/@ada.near/collectibles');
    expect(peekVaultPlaceHold()).toBe('/@ada.near/collectibles');
    expect(
      vaultBackPopsHeldDrop(
        peekVaultPlaceHold(),
        '/@ada.near/collectibles'
      )
    ).toBe(true);
    expect(
      vaultBackPopsHeldDrop(peekVaultPlaceHold(), '/@ada.near/collectibles/')
    ).toBe(true);
    expect(vaultBackPopsHeldDrop(peekVaultPlaceHold(), '/market')).toBe(
      false
    );
    setVaultPlaceHold(null);
    expect(peekVaultPlaceHold()).toBeNull();
    expect(
      vaultBackPopsHeldDrop(peekVaultPlaceHold(), '/@ada.near/collectibles')
    ).toBe(false);
  });
});
