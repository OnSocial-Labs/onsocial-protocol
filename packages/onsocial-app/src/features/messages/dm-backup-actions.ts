/** Chain record first. A declined wallet must not leave a blob for a different key. */
export async function publishPasskeyBackup(steps: {
  registerBackupDevice: () => Promise<unknown>;
  putBackupBlob: () => Promise<unknown>;
}): Promise<void> {
  await steps.registerBackupDevice();
  await steps.putBackupBlob();
}
