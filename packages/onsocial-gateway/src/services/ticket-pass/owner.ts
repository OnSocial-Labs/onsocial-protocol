import { rpcQuery } from '../../rpc/index.js';
import {
  nearPublicKeyFromTicketPayload,
  type TicketPassLivePayload,
} from './crypto.js';

function queryMissingKey(result: unknown): boolean {
  if (!result || typeof result !== 'object') return true;
  const error = (result as { error?: unknown }).error;
  if (error == null || error === '') return false;
  const text = typeof error === 'string' ? error : JSON.stringify(error);
  return /unknown_access_key|does not exist|accesskeynotfound/i.test(text);
}

/** Signing public key is listed on the ticket owner account. */
export async function ticketPassSigningKeyOnOwner(
  ownerId: string,
  payload: TicketPassLivePayload
): Promise<boolean> {
  const owner = ownerId.trim();
  if (!owner) return false;
  const nearKey = nearPublicKeyFromTicketPayload(payload);
  try {
    const viewed = await rpcQuery<{
      permission?: unknown;
      error?: unknown;
    }>({
      request_type: 'view_access_key',
      account_id: owner,
      public_key: nearKey,
      finality: 'final',
    });
    if (queryMissingKey(viewed)) return false;
    return viewed.permission != null;
  } catch {
    return false;
  }
}
