/** @vitest-environment jsdom */

import { encode } from 'uqr';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { DmQrPanel } from './dm-backup-views';

function paintPassQr(value: string): { data: Uint8ClampedArray; size: number } {
  const qr = encode(value, { ecc: 'M', border: 4 });
  const scale = 8;
  const size = qr.size * scale;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < qr.size; y += 1) {
    for (let x = 0; x < qr.size; x += 1) {
      const black = qr.data[y]?.[x] === true;
      const channel = black ? 17 : 255;
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const index = ((y * scale + dy) * size + (x * scale + dx)) * 4;
          data[index] = channel;
          data[index + 1] = channel;
          data[index + 2] = channel;
          data[index + 3] = 255;
        }
      }
    }
  }
  return { data, size };
}

function TransferScanHarness() {
  const [value, setValue] = useState('');
  return (
    <DmQrPanel
      title="Transfer history via QR"
      code={null}
      imageUrl={null}
      exp={null}
      error={null}
      paste={{
        value,
        onChange: setValue,
        onSubmit: () => undefined,
        pending: false,
      }}
      onBack={() => undefined}
    />
  );
}

describe('DM transfer QR scan', () => {
  const payload = 'os-dm-qr|transfer-history|scan-lands-in-paste';
  let painted: { data: Uint8ClampedArray; size: number };

  beforeEach(() => {
    painted = paintPassQr(payload);
    class ResizeObserverStub {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    vi.stubGlobal('BarcodeDetector', undefined);
    Object.defineProperty(window, 'BarcodeDetector', {
      configurable: true,
      value: undefined,
    });

    const track = { stop: vi.fn() };
    const stream = {
      getTracks: () => [track],
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => stream),
      },
    });

    Object.defineProperty(HTMLVideoElement.prototype, 'readyState', {
      configurable: true,
      get: () => 4,
    });
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', {
      configurable: true,
      get: () => painted.size,
    });
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', {
      configurable: true,
      get: () => painted.size,
    });
    HTMLVideoElement.prototype.play = vi.fn(async () => undefined);

    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({
        data: painted.data,
        width: painted.size,
        height: painted.size,
      })),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('decodes a generated QR into the paste field', async () => {
    render(<TransferScanHarness />);
    const field = screen.getByLabelText(
      'Paste a transfer code'
    ) as HTMLTextAreaElement;
    await waitFor(
      () => {
        expect(field.value).toBe(payload);
      },
      { timeout: 3000 }
    );
  });

  it('retries the camera chunk after a failed load', async () => {
    vi.resetModules();
    let attempts = 0;
    vi.doMock('@/features/scarces/ticket-door-camera', async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('chunk failed');
      }
      return await vi.importActual('@/features/scarces/ticket-door-camera');
    });
    const { DmQrPanel: ReloadedQrPanel } = await import('./dm-backup-views');

    function ReloadedHarness() {
      const [value, setValue] = useState('');
      return (
        <ReloadedQrPanel
          title="Transfer history via QR"
          code={null}
          imageUrl={null}
          exp={null}
          error={null}
          paste={{
            value,
            onChange: setValue,
            onSubmit: () => undefined,
            pending: false,
          }}
          onBack={() => undefined}
        />
      );
    }

    const first = render(<ReloadedHarness />);
    await waitFor(() => {
      expect(
        screen.getByText(
          'Camera blocked in this browser. Paste a transfer code instead.'
        )
      ).toBeTruthy();
    });
    expect(attempts).toBe(1);
    first.unmount();

    render(<ReloadedHarness />);
    await waitFor(() => {
      expect(document.querySelector('.ticket-door-camera.is-live')).toBeTruthy();
    });
    expect(attempts).toBe(2);
    vi.doUnmock('@/features/scarces/ticket-door-camera');
  });
});
