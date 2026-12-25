import { afterEach, describe, expect, it } from 'vitest';
import {
  dropMessagesThreadOnViewerChange,
  resetMessagesPanelViewerForTests,
  takeMessagesPanelViewerDrop,
} from './messages-panel-viewer';

afterEach(() => {
  resetMessagesPanelViewerForTests();
});

describe('dropMessagesThreadOnViewerChange', () => {
  it('keeps the thread on first paint and first sign-in', () => {
    expect(dropMessagesThreadOnViewerChange(undefined, 'alice.testnet')).toBe(
      false
    );
    expect(dropMessagesThreadOnViewerChange(null, 'alice.testnet')).toBe(false);
    expect(dropMessagesThreadOnViewerChange(null, null)).toBe(false);
  });

  it('drops the thread on logout and on a different account', () => {
    expect(dropMessagesThreadOnViewerChange('alice.testnet', null)).toBe(true);
    expect(
      dropMessagesThreadOnViewerChange('alice.testnet', 'bob.testnet')
    ).toBe(true);
    expect(
      dropMessagesThreadOnViewerChange('Alice.Testnet', 'alice.testnet')
    ).toBe(false);
  });
});

describe('takeMessagesPanelViewerDrop', () => {
  it('survives a remount after the signed-in viewer changes', () => {
    expect(takeMessagesPanelViewerDrop('alice.testnet')).toBe(false);
    expect(takeMessagesPanelViewerDrop('bob.testnet')).toBe(true);
    expect(takeMessagesPanelViewerDrop(null)).toBe(true);
    expect(takeMessagesPanelViewerDrop('carol.testnet')).toBe(false);
  });
});
