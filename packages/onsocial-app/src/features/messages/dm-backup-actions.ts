/** Chain record first. A declined wallet must not leave a blob for a different key. */
export async function publishPasskeyBackup(steps: {
  registerBackupDevice: () => Promise<unknown>;
  putBackupBlob: () => Promise<unknown>;
}): Promise<void> {
  await steps.registerBackupDevice();
  try {
    await steps.putBackupBlob();
  } catch {
    try {
      await steps.putBackupBlob();
    } catch {
      throw new Error(
        'The backup key was saved on chain, but the encrypted blob upload failed. Redo backup setup.'
      );
    }
  }
}
