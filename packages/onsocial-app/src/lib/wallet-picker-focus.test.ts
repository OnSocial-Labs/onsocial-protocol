/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import { focusOpenWalletPicker } from './wallet-picker-focus';

describe('focusOpenWalletPicker', () => {
  it('moves focus into the wallet picker', () => {
    document.body.innerHTML = `
      <button id="connect">Connect</button>
      <div class="hot-connector-popup">
        <button id="wallet">onsocial.id</button>
      </div>
    `;
    document.getElementById('connect')?.focus();
    expect(document.activeElement?.id).toBe('connect');
    expect(focusOpenWalletPicker(document)).toBe(true);
    expect(document.activeElement?.id).toBe('wallet');
  });

  it('skips the hidden popup a background wallet call mounts', () => {
    document.body.innerHTML = `
      <div class="hot-connector-popup" style="display: none;">
        <button id="sandbox">hidden</button>
      </div>
      <div class="hot-connector-popup" style="display: block;">
        <button id="wallet">onsocial.id</button>
      </div>
    `;
    expect(focusOpenWalletPicker(document)).toBe(true);
    expect(document.activeElement?.id).toBe('wallet');
  });

  it('is false when the picker is not mounted', () => {
    document.body.innerHTML = '<button id="connect">Connect</button>';
    expect(focusOpenWalletPicker(document)).toBe(false);
  });
});
