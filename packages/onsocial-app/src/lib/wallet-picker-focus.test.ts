/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import {
  focusOpenWalletPicker,
  labelOpenWalletPicker,
  watchOpenWalletPickerFocus,
} from './wallet-picker-focus';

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

describe('labelOpenWalletPicker', () => {
  it('names the icon buttons and adds Close', () => {
    document.body.innerHTML = `
      <div class="hot-connector-popup" style="display: block;">
        <div class="modal-header">
          <p>Select wallet</p>
          <button class="settings-button"></button>
        </div>
      </div>
    `;
    expect(labelOpenWalletPicker(document)).toBe(true);
    const root = document.querySelector('.hot-connector-popup');
    expect(root?.getAttribute('role')).toBe('dialog');
    expect(root?.getAttribute('aria-label')).toBe('Select wallet');
    expect(
      document.querySelector('.settings-button')?.getAttribute('aria-label')
    ).toBe('Wallet settings');
    expect(
      document
        .querySelector('[data-onsocial-wallet-close]')
        ?.getAttribute('aria-label')
    ).toBe('Close');
    expect(
      (
        document.querySelector(
          '[data-onsocial-wallet-close]'
        ) as HTMLButtonElement | null
      )?.style.width
    ).toBe('var(--os-nav-band,2.35rem)');
  });
});

describe('watchOpenWalletPickerFocus', () => {
  it('returns focus to the opener after the picker leaves', () => {
    document.body.innerHTML = '<button id="connect">Connect</button>';
    const connect = document.getElementById('connect');
    connect?.focus();
    const stop = watchOpenWalletPickerFocus(document);
    const popup = document.createElement('div');
    popup.className = 'hot-connector-popup';
    popup.style.display = 'block';
    popup.innerHTML = '<button id="wallet">onsocial.id</button>';
    document.body.append(popup);
    expect(focusOpenWalletPicker(document)).toBe(true);
    popup.remove();
    stop();
    expect(document.activeElement?.id).toBe('connect');
  });

  it('returns focus when the picker leaves before the watch stops', async () => {
    document.body.innerHTML = '<button id="connect">Connect</button>';
    const connect = document.getElementById('connect');
    connect?.focus();
    const stop = watchOpenWalletPickerFocus(document);
    const popup = document.createElement('div');
    popup.className = 'hot-connector-popup';
    popup.style.display = 'block';
    popup.innerHTML =
      '<div class="modal-header"><p>Select wallet</p><button class="settings-button"></button></div>';
    document.body.append(popup);
    await Promise.resolve();
    expect(labelOpenWalletPicker(document)).toBe(true);
    expect(focusOpenWalletPicker(document)).toBe(true);
    popup.remove();
    document.body.focus();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement?.id).toBe('connect');
    stop();
  });

  it('returns focus to the control that opened the picker after it was disabled', async () => {
    document.body.innerHTML = '<button id="connect">Connect</button>';
    const connect = document.getElementById('connect') as HTMLButtonElement;
    connect.focus();
    connect.disabled = true;
    document.body.focus();
    const stop = watchOpenWalletPickerFocus(document, connect);
    const popup = document.createElement('div');
    popup.className = 'hot-connector-popup';
    popup.style.display = 'block';
    popup.innerHTML =
      '<div class="modal-header"><p>Select wallet</p><button class="settings-button"></button></div>';
    document.body.append(popup);
    await Promise.resolve();
    popup.remove();
    connect.disabled = false;
    document.body.focus();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement?.id).toBe('connect');
    stop();
  });

  it('returns focus after the watch stops if the picker is still painted', async () => {
    document.body.innerHTML = '<button id="connect">Connect</button>';
    const connect = document.getElementById('connect');
    connect?.focus();
    const stop = watchOpenWalletPickerFocus(document, connect);
    const popup = document.createElement('div');
    popup.className = 'hot-connector-popup';
    popup.style.display = 'block';
    popup.innerHTML =
      '<div class="modal-header"><p>Select wallet</p><button class="settings-button"></button></div>';
    document.body.append(popup);
    await Promise.resolve();
    expect(labelOpenWalletPicker(document)).toBe(true);
    const settings = document.querySelector(
      '.settings-button'
    ) as HTMLButtonElement;
    settings.focus();
    expect(document.activeElement).toBe(settings);
    stop();
    popup.style.display = 'none';
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement?.id).toBe('connect');
    popup.remove();
    expect(document.activeElement?.id).toBe('connect');
  });
});
