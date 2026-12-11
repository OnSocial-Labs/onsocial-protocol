import { DmRegistrationError, OnSocialError } from '@onsocial/sdk';

/** Shown before the wallet signs a device registration. */
export const DM_REGISTER_DEVICE_COPY =
  'Registering signs a NEAR account message (NEP-413). If the storage allowance is used up, the wallet opens a deposit of about 0.025–0.03 NEAR. Unused deposit is refunded.';

export function dmRevokeConfirmBody(
  shortId: string,
  thisBrowser: boolean
): string {
  const wallet = 'Revoking confirms a 1-yoctoNEAR wallet transaction.';
  if (!thisBrowser) {
    return `${shortId} will no longer open messages. ${wallet}`;
  }
  return `${shortId} will no longer open messages. ${wallet} This browser's keys will be deleted, and messages already on this device will no longer open.`;
}

export function isUnregisteredDeviceError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof OnSocialError && error.status === 401) return true;
  if (
    error instanceof DmRegistrationError &&
    (error.code === 'DEVICE_NOT_REGISTERED' || error.code === 'KEY_MISSING')
  ) {
    return true;
  }
  const message = error instanceof Error ? error.message : '';
  return /unregistered device/i.test(message);
}

/** A revoked or missing on-chain device should offer setup, not a dead error. */
export function mailboxNeedsDeviceSetup(input: {
  error?: unknown;
  localDeviceId: string | null;
  registeredDeviceIds: readonly string[] | null;
}): boolean {
  if (isUnregisteredDeviceError(input.error)) return true;
  if (
    input.localDeviceId &&
    input.registeredDeviceIds &&
    !input.registeredDeviceIds.includes(input.localDeviceId)
  ) {
    return true;
  }
  return false;
}
