import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as appGatewayAuth from '@/lib/app-gateway-auth';
import {
  registerTicketPassPresentation,
  resolveTicketPassDoorScan,
  resolveTicketPassPresentation,
} from '@/features/scarces/ticket-pass-gateway';

vi.mock('@/lib/app-gateway-auth', () => ({
  ensureAppGatewayAuth: vi.fn(),
  getCachedAppGatewayAuth: vi.fn(),
}));

describe('ticket-pass-gateway', () => {
  beforeEach(() => {
    vi.mocked(appGatewayAuth.getCachedAppGatewayAuth).mockReturnValue(
      'test-token'
    );
    vi.mocked(appGatewayAuth.ensureAppGatewayAuth).mockResolvedValue(
      'test-token'
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('registers a presentation and returns os4 qr value', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          passId: 'abc123',
          qrValue: 'os4|abc123',
          expMs: Date.now() + 60_000,
        }),
      })
    );

    const result = await registerTicketPassPresentation({
      accountId: 'alice.testnet',
      signedPayload: 'os2|a|a:1|9|pk|n|s',
      sessionPublicKey: 'ed25519:abc',
    });
    expect(result).toEqual({
      passId: 'abc123',
      qrValue: 'os4|abc123',
      expMs: expect.any(Number),
    });
  });

  it('returns null when register fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) })
    );
    const result = await registerTicketPassPresentation({
      accountId: 'alice.testnet',
      signedPayload: 'os2|a|a:1|9|pk|n|s',
      sessionPublicKey: 'ed25519:abc',
    });
    expect(result).toBeNull();
  });

  it('resolves os4 scans via the gateway', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          signedPayload: 'os2|gate|gate:1|9|pk|n|s',
        }),
      })
    );
    await expect(resolveTicketPassPresentation('abc')).resolves.toBe(
      'os2|gate|gate:1|9|pk|n|s'
    );
    await expect(resolveTicketPassDoorScan('os4|abc')).resolves.toBe(
      'os2|gate|gate:1|9|pk|n|s'
    );
  });

  it('passes through full live codes without resolve', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const raw = 'os2|gate|gate:1|9|pk|n|s';
    await expect(resolveTicketPassDoorScan(raw)).resolves.toBe(raw);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});