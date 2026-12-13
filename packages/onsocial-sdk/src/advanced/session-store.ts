import type { Network } from '../types.js';

export type StoredSessionContract = 'core' | 'scarces' | 'rewards' | 'token';

/** Serialized session metadata. */
export interface StoredSession {
  v: 2;
  accountId: string;
  contract: StoredSessionContract;
  contractId: string;
  network: Network;
  publicKey: string;
  /**
   * 32-byte seed as unpadded base64url. Ed25519 stores the JWK `d` seed.
   * ML-DSA-65 stores only the 32-byte keygen seed (43 characters), never the
   * 4,032-byte expanded secret. The full `ml-dsa-65:` public key stays here
   * so DeleteKey can name it.
   */
  secretSeedB64u: string;
  path?: string;
  lastNonce: number;
  expiresAtMs?: number;
  /** Access-key method list. Absent on sessions created before `execute_session`. */
  methodNames?: string[];
  /** Last `execute_app` proof nonce. Absent until the first signed app call. */
  appAuthNonce?: number;
}

export interface KeyStore {
  get(id: string): Promise<StoredSession | null>;
  set(id: string, value: StoredSession): Promise<void>;
  delete(id: string): Promise<void>;
}
