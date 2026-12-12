import { passkeyPrfSalt } from '@onsocial/sdk';
import { ACTIVE_NEAR_NETWORK, type AppNearNetwork } from '@/lib/app-config';

const TESTNET_RP_ID = 'testnet.app.onsocial.id';
const MAINNET_RP_ID = 'onsocial.id';

/** Locked relying party ids. Localhost is only for dev and Playwright. */
export function dmPasskeyRpId(
  hostname: string,
  network: AppNearNetwork = ACTIVE_NEAR_NETWORK
): string {
  const host = hostname.trim().toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1') return host;
  return network === 'mainnet' ? MAINNET_RP_ID : TESTNET_RP_ID;
}

export function passkeyPrfAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof PublicKeyCredential !== 'undefined' &&
    typeof navigator.credentials?.create === 'function'
  );
}

type PrfResults = { first?: ArrayBuffer };

type PrfCreate = {
  prf?: { results?: PrfResults };
};

export async function requestPasskeyPrf(input: {
  accountId: string;
  mode: 'create' | 'get';
  credentialId?: string | null;
}): Promise<{ prf: Uint8Array; credentialId: string }> {
  if (!passkeyPrfAvailable() || !navigator.credentials) {
    throw new Error('This browser cannot use a passkey.');
  }
  const rpId = dmPasskeyRpId(window.location.hostname);
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const salt = passkeyPrfSalt();
  const account = input.accountId.trim().toLowerCase();
  if (input.mode === 'create') {
    const credential = (await navigator.credentials.create({
      publicKey: {
        rp: { id: rpId, name: 'OnSocial' },
        user: {
          id: new TextEncoder().encode(account),
          name: account,
          displayName: account,
        },
        challenge,
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        authenticatorSelection: {
          residentKey: 'required',
          userVerification: 'required',
        },
        timeout: 60_000,
        extensions: {
          prf: { eval: { first: salt } },
        } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
    return readPrf(credential, 'create');
  }
  const credential = (await navigator.credentials.get({
    publicKey: {
      rpId,
      challenge,
      userVerification: 'required',
      timeout: 60_000,
      allowCredentials: input.credentialId
        ? [
            {
              type: 'public-key',
              id: asBuffer(base64UrlToBytes(input.credentialId)),
            },
          ]
        : undefined,
      extensions: {
        prf: { eval: { first: salt } },
      } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  return readPrf(credential, 'get');
}

function readPrf(
  credential: PublicKeyCredential | null,
  mode: 'create' | 'get'
): { prf: Uint8Array; credentialId: string } {
  if (!credential) throw new Error('Passkey was cancelled.');
  const results = (credential.getClientExtensionResults() as PrfCreate).prf
    ?.results?.first;
  if (!results || results.byteLength < 32) {
    throw new Error(
      mode === 'create'
        ? 'This passkey does not support history backup.'
        : 'Unlock the passkey again to show the recovery words.'
    );
  }
  return {
    prf: new Uint8Array(results),
    credentialId: bytesToBase64Url(new Uint8Array(credential.rawId)),
  };
}

function asBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const pad =
    padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4));
  const binary = atob(padded + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
