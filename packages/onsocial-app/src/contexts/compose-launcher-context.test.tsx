// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ComposeLauncherProvider,
  useComposeLauncher,
  useRegisterComposeAction,
} from '@/contexts/compose-launcher-context';

afterEach(() => {
  cleanup();
});

function Pen() {
  useRegisterComposeAction(() => undefined, 'post');
  return null;
}

function DockPen() {
  const compose = useComposeLauncher();
  return <div>{compose?.type === 'action' ? compose.entry.kind : 'none'}</div>;
}

describe('ComposeLauncherProvider', () => {
  it('exports the compose launcher provider', () => {
    expect(typeof ComposeLauncherProvider).toBe('function');
  });

  it('paints the dock pen on the first render after the surface registers', () => {
    render(
      <ComposeLauncherProvider>
        <Pen />
        <DockPen />
      </ComposeLauncherProvider>
    );
    expect(screen.getByText('post')).toBeTruthy();
  });
});
