import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AccountNotFoundScreen } from '@/components/account/account-not-found-screen';

vi.mock('next/navigation', () => ({
  usePathname: () => '/@missing.testnet',
}));

vi.mock('@/components/os/summon-launcher', () => ({
  AppShellLauncher: () => null,
  PortfolioLauncher: () => null,
}));

describe('AccountNotFoundScreen', () => {
  it('marks the missing account so the profile cover can drop', () => {
    const html = renderToStaticMarkup(<AccountNotFoundScreen />);
    expect(html).toContain('data-account-not-found="true"');
    expect(html).toContain('Account not found');
  });
});
