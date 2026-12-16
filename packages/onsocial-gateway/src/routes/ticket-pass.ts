import { Router } from 'express';
import type { Request, Response } from 'express';
import {
  encodeTicketPassPresentQr,
  verifyTicketPassLivePayload,
} from '../services/ticket-pass/crypto.js';
import { ticketPassSigningKeyOnOwner } from '../services/ticket-pass/owner.js';
import { scarcesTokenOwnerId } from '../services/ticket-pass/token-owner.js';
import {
  ticketPassPresentationStore,
  type StoredTicketPassPresentation,
} from '../services/ticket-pass/store.js';
import { requireSummaryServiceKey, trustedSummaryViewer } from './summaries.js';

export const ticketPassRouter = Router();

function accountIdsEqual(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

ticketPassRouter.post('/register', async (req: Request, res: Response) => {
  if (!requireSummaryServiceKey(req, res)) return;
  const viewer = trustedSummaryViewer(req);
  if (!viewer) {
    res.status(401).json({
      error: 'Sign in to save this pass',
      code: 'viewer_required',
    });
    return;
  }

  const signedPayload =
    typeof req.body?.signedPayload === 'string'
      ? req.body.signedPayload.trim()
      : '';
  const sessionPublicKey =
    typeof req.body?.sessionPublicKey === 'string'
      ? req.body.sessionPublicKey.trim()
      : '';
  if (!signedPayload || !sessionPublicKey) {
    res.status(400).json({ error: 'Invalid request', code: 'invalid_body' });
    return;
  }

  const verified = verifyTicketPassLivePayload(signedPayload);
  if (!verified.ok) {
    res.status(400).json({
      error: 'Pass signature is invalid',
      code: verified.error,
    });
    return;
  }

  const { payload } = verified;
  const chainOwner = await scarcesTokenOwnerId(payload.tokenId);
  if (!chainOwner || !accountIdsEqual(chainOwner, viewer)) {
    res.status(403).json({
      error: 'Pass does not match the ticket owner',
      code: 'owner_mismatch',
    });
    return;
  }

  const keyOk = await ticketPassSigningKeyOnOwner(chainOwner, payload);
  if (!keyOk) {
    res.status(403).json({
      error: 'Pass signature does not match the ticket owner',
      code: 'key_not_on_owner',
    });
    return;
  }

  const nowMs = Date.now();
  await ticketPassPresentationStore.revokeForToken(
    payload.tokenId,
    chainOwner,
    nowMs
  );

  const passId = ticketPassPresentationStore.generatePassId();
  const row: StoredTicketPassPresentation = {
    passId,
    collectionId: payload.collectionId,
    tokenId: payload.tokenId,
    ownerId: chainOwner,
    expMs: payload.expMs,
    signedPayload,
    sessionPublicKey,
    createdAtMs: nowMs,
    revokedAtMs: null,
  };
  await ticketPassPresentationStore.put(row);

  res.json({
    passId,
    qrValue: encodeTicketPassPresentQr(passId),
    expMs: payload.expMs,
    collectionId: payload.collectionId,
    tokenId: payload.tokenId,
    ownerId: chainOwner,
  });
});

ticketPassRouter.get(
  '/resolve/:passId',
  async (req: Request, res: Response) => {
    if (!requireSummaryServiceKey(req, res)) return;
    const passId = String(req.params.passId ?? '').trim();
    if (!passId) {
      res.status(400).json({ error: 'Invalid pass id', code: 'invalid_id' });
      return;
    }
    const row = await ticketPassPresentationStore.get(passId);
    if (!row) {
      res.status(404).json({ error: 'Pass not found', code: 'not_found' });
      return;
    }
    res.json({
      passId: row.passId,
      signedPayload: row.signedPayload,
      collectionId: row.collectionId,
      tokenId: row.tokenId,
      ownerId: row.ownerId,
      expMs: row.expMs,
    });
  }
);

ticketPassRouter.post('/revoke', async (req: Request, res: Response) => {
  if (!requireSummaryServiceKey(req, res)) return;
  const viewer = trustedSummaryViewer(req);
  if (!viewer) {
    res.status(401).json({
      error: 'Sign in to manage this pass',
      code: 'viewer_required',
    });
    return;
  }
  const passId =
    typeof req.body?.passId === 'string' ? req.body.passId.trim() : '';
  if (!passId) {
    res.status(400).json({ error: 'Invalid request', code: 'invalid_body' });
    return;
  }
  const ok = await ticketPassPresentationStore.revoke(
    passId,
    viewer,
    Date.now()
  );
  if (!ok) {
    res.status(404).json({ error: 'Pass not found', code: 'not_found' });
    return;
  }
  res.json({ ok: true });
});
