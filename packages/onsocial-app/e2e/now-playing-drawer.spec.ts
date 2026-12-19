import { expect, test, type Page } from '@playwright/test';
import { dismissNextDevOverlay, gotoApp } from './helpers';
import {
  expectCollectionPageSettled,
  stubCollectionPageGraph,
} from './helpers/collection-page';
import { setE2eGraphDrop } from './helpers/e2e-graph';

/**
 * The dock host has no real media in CI. Arm play/pause/duration on that
 * element only so the engaged session and the scrubber can be exercised.
 */
async function armDockAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    const pause = HTMLMediaElement.prototype.pause;
    const dock = (node: HTMLMediaElement) =>
      node.classList.contains('collectibles-now-playing-host-audio');

    HTMLMediaElement.prototype.play = function dockPlay() {
      if (!dock(this)) return play.call(this);
      let time = 0;
      Object.defineProperty(this, 'paused', {
        configurable: true,
        get: () => false,
      });
      Object.defineProperty(this, 'duration', {
        configurable: true,
        get: () => 90,
      });
      Object.defineProperty(this, 'currentTime', {
        configurable: true,
        get: () => time,
        set: (next: number) => {
          time = next;
          this.dispatchEvent(new Event('seeked'));
        },
      });
      this.dispatchEvent(new Event('play'));
      this.dispatchEvent(new Event('durationchange'));
      return Promise.resolve();
    };

    HTMLMediaElement.prototype.pause = function dockPause() {
      if (!dock(this)) return pause.call(this);
      Object.defineProperty(this, 'paused', {
        configurable: true,
        get: () => true,
      });
      this.dispatchEvent(new Event('pause'));
    };
  });
}

async function playAlbumThenLeave(page: Page): Promise<void> {
  await setE2eGraphDrop(page, 'default');
  await stubCollectionPageGraph(page);
  await armDockAudio(page);
  await gotoApp(page, '/collection/night-drive');
  await expectCollectionPageSettled(page);
  await dismissNextDevOverlay(page);
  await page.getByRole('button', { name: 'Play One', exact: true }).click();
  await dismissNextDevOverlay(page);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/drops(?:\?|$)/, { timeout: 15_000 });
  await expect(
    page.getByRole('button', { name: /Now playing One/ })
  ).toBeVisible({ timeout: 15_000 });
}

test.describe('dock now-playing drawer', () => {
  test('one tap opens mini controls and stop closes the drawer', async ({
    page,
  }) => {
    await playAlbumThenLeave(page);
    const chip = page.getByRole('button', { name: /Now playing One/ });
    await chip.click();

    // Album stays in the dialog name when the track changes.
    const drawer = page.getByRole('dialog', { name: /Night Drive/ });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText('Night Drive')).toBeVisible();
    await expect(
      drawer.getByRole('button', { name: 'Pause One', exact: true })
    ).toBeVisible();
    await expect(
      drawer.getByRole('button', { name: 'Previous track', exact: true })
    ).toBeVisible();
    await expect(
      drawer.getByRole('button', { name: 'Next track', exact: true })
    ).toBeVisible();
    await expect(drawer.getByRole('slider', { name: 'Seek' })).toBeEnabled();
    await expect(drawer.locator('.scarce-clip-time-total')).toHaveText('1:30');

    await drawer
      .getByRole('button', { name: 'Pause One', exact: true })
      .click();
    await expect(
      drawer.getByRole('button', { name: 'Play One', exact: true })
    ).toBeVisible();
    await drawer.getByRole('button', { name: 'Play One', exact: true }).click();
    await expect(
      drawer.getByRole('button', { name: 'Pause One', exact: true })
    ).toBeVisible();

    await drawer.getByRole('slider', { name: 'Seek' }).evaluate((node) => {
      const input = node as HTMLInputElement;
      const setValue = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set;
      setValue?.call(input, '30');
      const tracker = (
        input as HTMLInputElement & {
          _valueTracker?: { setValue: (value: string) => void };
        }
      )._valueTracker;
      tracker?.setValue('0');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(drawer.locator('.scarce-clip-time-elapsed')).toHaveText(
      '0:30'
    );

    await drawer
      .getByRole('button', { name: 'Next track', exact: true })
      .click();
    await expect(drawer.getByRole('heading', { name: /^Two/ })).toBeVisible();
    await expect(
      drawer.getByRole('button', { name: 'Pause Two', exact: true })
    ).toBeVisible();

    await drawer.getByRole('menuitem', { name: /Stop/ }).click();
    await expect(drawer).toBeHidden();
    await expect(page.getByRole('button', { name: /Now playing/ })).toHaveCount(
      0
    );
  });

  test('jump to drop leaves the drawer and opens the drop', async ({
    page,
  }) => {
    await playAlbumThenLeave(page);
    await page.getByRole('button', { name: /Now playing One/ }).click();
    const drawer = page.getByRole('dialog', { name: /One/ });
    await drawer.getByRole('menuitem', { name: /Jump to drop/ }).click();
    await expect(page).toHaveURL(/\/collection\/night-drive/);
    await expect(drawer).toBeHidden();
    await expect(page.getByRole('button', { name: /Now playing/ })).toHaveCount(
      0
    );
  });
});
