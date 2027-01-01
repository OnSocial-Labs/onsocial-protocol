import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { APP_DISCOVER_PATH } from '@/lib/app-routes';
import {
  appShellOsApps,
  gateOsApps,
  ownerPortfolioOsApps,
  visitorPortfolioOsApps,
} from '@/lib/os-apps';

describe('unified dock Back wiring', () => {
  it('routes every Launcher Discover tile to canonical /discover', () => {
    const sets = [
      gateOsApps(),
      appShellOsApps(null),
      appShellOsApps('alice.near'),
      ownerPortfolioOsApps('alice.near'),
      visitorPortfolioOsApps('bob.near', 'alice.near'),
      visitorPortfolioOsApps('bob.near', null),
    ];
    for (const apps of sets) {
      const discover = apps.find((app) => app.id === 'discover');
      expect(discover?.href).toBe(APP_DISCOVER_PATH);
    }
  });

  it('uses unified useOsDockBack on PortfolioSummonDock and OsAppScreen', () => {
    const libDir = dirname(fileURLToPath(import.meta.url));
    const dock = readFileSync(
      join(libDir, '../components/portfolio/portfolio-summon-dock.tsx'),
      'utf8'
    );
    const screen = readFileSync(
      join(libDir, '../components/app/os-app-screen.tsx'),
      'utf8'
    );
    const providers = readFileSync(
      join(libDir, '../components/providers/app-providers.tsx'),
      'utf8'
    );
    const launcher = readFileSync(
      join(libDir, '../components/os/summon-launcher.tsx'),
      'utf8'
    );
    const providerImpl = readFileSync(
      join(libDir, '../components/providers/os-face-leave-provider.tsx'),
      'utf8'
    );
    expect(dock).toContain('useOsDockBack');
    expect(dock).not.toContain('useOsFaceLeave');
    expect(screen).toContain('useOsDockBack(backFallbackHref)');
    expect(screen).toContain('const effectiveDockBack = onDockBack ?? defaultDockBack');
    expect(providers).toContain('OsFaceLeaveProvider');
    expect(providerImpl).toContain('readProfilePlace()');
    expect(providerImpl).toContain('closeProfilePlace()');
    expect(launcher).toContain('useSheetFocusTrap');
  });
});
