/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest';
import {
  readLocalItem,
  readSessionItem,
  resetBrowserStorageMemory,
  writeLocalItem,
  writeSessionItem,
} from '@/lib/browser-storage';

describe('browser storage guards', () => {
  afterEach(() => {
    resetBrowserStorageMemory();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('falls back to memory when the localStorage getter throws', () => {
    const descriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('denied');
      },
    });
    try {
      writeLocalItem('onsocial.test', 'kept');
      expect(readLocalItem('onsocial.test')).toBe('kept');
    } finally {
      if (descriptor) Object.defineProperty(window, 'localStorage', descriptor);
    }
  });

  it('does not revive a key after live storage drops it', () => {
    writeLocalItem('onsocial.test', 'kept');
    window.localStorage.removeItem('onsocial.test');
    expect(readLocalItem('onsocial.test')).toBeNull();
  });

  it('falls back to memory when the sessionStorage getter throws', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      window,
      'sessionStorage'
    );
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get() {
        throw new Error('denied');
      },
    });
    try {
      writeSessionItem('onsocial.test.session', 'open');
      expect(readSessionItem('onsocial.test.session')).toBe('open');
    } finally {
      if (descriptor) {
        Object.defineProperty(window, 'sessionStorage', descriptor);
      }
    }
  });
});
