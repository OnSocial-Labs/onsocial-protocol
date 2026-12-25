/** @vitest-environment jsdom */

import { describe, expect, it } from 'vitest';
import {
  rememberCollectiblesManageFocus,
  restoreCollectiblesManageFocus,
} from '@/features/collectibles/collectibles-manage-focus';

describe('collectibles manage focus', () => {
  it('returns focus to the remembered Manage button', async () => {
    const button = document.createElement('button');
    button.setAttribute('aria-label', 'Manage Hello');
    document.body.append(button);
    rememberCollectiblesManageFocus(button);
    restoreCollectiblesManageFocus();
    await Promise.resolve();
    expect(document.activeElement).toBe(button);
    button.remove();
  });
});
