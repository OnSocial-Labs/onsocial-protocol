// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ComposeLauncherProvider } from '@/contexts/compose-launcher-context';

describe('ComposeLauncherProvider', () => {
  it('exports the compose launcher provider', () => {
    expect(typeof ComposeLauncherProvider).toBe('function');
  });
});
