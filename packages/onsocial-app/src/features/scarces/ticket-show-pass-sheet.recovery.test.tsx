/** @vitest-environment jsdom */

import type { ReactNode } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { generateEd25519Key } from '@onsocial/sdk/advanced';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TicketShowPassSheet } from '@/features/scarces/ticket-show-pass-sheet';
import { signTicketPassLive } from '@/features/scarces/ticket-pass-live';
import { writeSavedTicketPass } from '@/features/scarces/ticket-pass-saved';
import type { TicketTokenStatus } from '@/features/scarces/ticket-token-status';
import {
  TICKET_PASS_ALLOW_ACCESS,
  TICKET_PASS_RECOVERY_PRESENTATION,
} from '@/features/scarces/ticket-door-voice';

const OWNER = 'alice.testnet';
const COLLECTION = 'gate-pass';
const TOKEN = 'gate-pass:1';
const SAVED_QR = 'os4|saved-door';
const REREGISTER_QR = 'os4|reregistered-door';
const RESIGN_QR = 'os4|resigned-door';

const harness = vi.hoisted(() => ({
  session: null as {
    accountId: string;
    network: 'testnet';
    contract: 'core';
    path: string;
    publicKey: string;
    expiresAt: number;
    key: {
      publicKey: string;
      sign: (bytes: Uint8Array) => Uint8Array | Promise<Uint8Array>;
    };
  } | null,
  registerCalls: [] as string[],
  registerImpl: async (_input: {
    signedPayload: string;
  }): Promise<{ passId: string; qrValue: string; expMs: number } | null> =>
    null,
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: OWNER,
    resumeSocialSession: async () => false,
  }),
}));

vi.mock('@/components/os/os-media-face-shell', () => ({
  OsMediaFaceShell: ({
    open,
    children,
  }: {
    open: boolean;
    children: ReactNode;
  }) => (open ? <div>{children}</div> : null),
}));

vi.mock('@/features/scarces/drop-artwork-preview', () => ({
  DropArtOverlay: () => null,
}));

vi.mock('@/features/scarces/ticket-claim-refund-action', () => ({
  TicketClaimRefundAction: () => null,
}));

vi.mock('@/features/scarces/ticket-show-pass-session', () => ({
  restoreViewerSocialSession: async () => harness.session,
}));

vi.mock('@/features/scarces/show-pass-ahead', () => ({
  peekShowPassStatus: () => ({
    status: tokenStatus(),
    statusError: null,
  }),
  prefetchShowPass: async () => ({
    schedule: null,
    status: tokenStatus(),
    statusError: null,
  }),
}));

vi.mock('@/features/scarces/collection-creator-face', async () => {
  const actual = await vi.importActual<
    typeof import('@/features/scarces/collection-creator-face')
  >('@/features/scarces/collection-creator-face');
  return {
    ...actual,
    fetchCollectionCreatorFace: async () => ({
      avatarUrl: null,
      displayName: 'Alice',
    }),
  };
});

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({}),
}));

vi.mock('@/lib/near-access-key', () => ({
  accountOwnsPublicKey: async () => true,
}));

vi.mock('@/features/scarces/ticket-pass-gateway', () => ({
  resolveTicketPassPresentation: async () => null,
  registerTicketPassPresentation: async (input: { signedPayload: string }) => {
    harness.registerCalls.push(input.signedPayload);
    return harness.registerImpl(input);
  },
}));

function tokenStatus(): TicketTokenStatus {
  return {
    tokenId: TOKEN,
    ownerId: OWNER,
    creatorId: OWNER,
    minterId: OWNER,
    collectionId: COLLECTION,
    title: 'Gate Pass',
    mediaUrl: null,
    isValid: true,
    isRevoked: false,
    isExpired: false,
    isFullyRedeemed: false,
    isRefunded: false,
    redeemCount: 0,
    maxRedeems: 1,
  };
}

async function makeSession() {
  const key = await generateEd25519Key();
  return {
    accountId: OWNER,
    network: 'testnet' as const,
    contract: 'core' as const,
    path: `${OWNER}/`,
    publicKey: key.publicKey,
    expiresAt: Date.now() + 120_000,
    key,
  };
}

async function seedSavedPass(
  session: NonNullable<typeof harness.session>
): Promise<string> {
  const payload = await signTicketPassLive({
    session: session as never,
    collectionId: COLLECTION,
    tokenId: TOKEN,
    ttlMs: 86_400_000,
  });
  expect(payload).toBeTruthy();
  writeSavedTicketPass({
    tokenId: TOKEN,
    ownerId: OWNER,
    payload: payload!,
    expMs: Date.now() + 86_400_000,
    presentationId: 'saved-door',
    qrValue: SAVED_QR,
  });
  return payload!;
}

function renderPass() {
  return render(
    <TicketShowPassSheet
      open
      onClose={() => {}}
      title="Gate Pass"
      collectionId={COLLECTION}
      tokenId={TOKEN}
    />
  );
}

beforeEach(() => {
  harness.session = null;
  harness.registerCalls = [];
  harness.registerImpl = async () => null;
  window.localStorage.clear();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Show pass same-key presentation recovery', () => {
  it('re-registers the saved pass when the signing session is still on this device', async () => {
    const session = await makeSession();
    harness.session = session;
    const savedPayload = await seedSavedPass(session);
    harness.registerImpl = async () => ({
      passId: 'reregistered-door',
      qrValue: REREGISTER_QR,
      expMs: Date.now() + 86_400_000,
    });

    renderPass();

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Enlarge pass code for Gate Pass' })
      ).toBeTruthy();
    });
    expect(screen.queryByText(TICKET_PASS_RECOVERY_PRESENTATION)).toBeNull();
    expect(
      screen.queryByRole('button', { name: TICKET_PASS_ALLOW_ACCESS })
    ).toBeNull();
    expect(harness.registerCalls).toEqual([savedPayload]);
  });

  it('signs a new door code with the same session when re-register fails', async () => {
    const session = await makeSession();
    harness.session = session;
    const savedPayload = await seedSavedPass(session);
    harness.registerImpl = async (input) => {
      if (input.signedPayload === savedPayload) return null;
      return {
        passId: 'resigned-door',
        qrValue: RESIGN_QR,
        expMs: Date.now() + 86_400_000,
      };
    };

    renderPass();

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Enlarge pass code for Gate Pass' })
      ).toBeTruthy();
    });
    expect(screen.queryByText(TICKET_PASS_RECOVERY_PRESENTATION)).toBeNull();
    expect(
      screen.queryByRole('button', { name: TICKET_PASS_ALLOW_ACCESS })
    ).toBeNull();
    expect(harness.registerCalls[0]).toBe(savedPayload);
    expect(harness.registerCalls.length).toBeGreaterThan(1);
    expect(harness.registerCalls[1]).not.toBe(savedPayload);
  });

  it('keeps Allow access when this device has no session that can sign', async () => {
    const session = await makeSession();
    harness.session = null;
    await seedSavedPass(session);

    renderPass();

    await waitFor(() => {
      expect(screen.getByText(TICKET_PASS_RECOVERY_PRESENTATION)).toBeTruthy();
    });
    expect(
      screen.getByRole('button', { name: TICKET_PASS_ALLOW_ACCESS })
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Enlarge pass code for Gate Pass' })
    ).toBeNull();
    expect(harness.registerCalls).toEqual([]);
  });
});
