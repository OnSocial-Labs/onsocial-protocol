import type { AccountKeyPosture } from '@/lib/account-key-posture';

const LABEL: Partial<Record<AccountKeyPosture, string>> = {
  mixed: 'PQ ready',
  pq: 'Post-quantum key',
};

/**
 * Subtle status pill for an account that holds an ML-DSA-65 key.
 * Ed25519-only accounts render nothing.
 */
export function AccountKeyPostureBadge({
  posture,
}: {
  posture: AccountKeyPosture | null;
}) {
  const label = posture ? LABEL[posture] : undefined;
  if (!label) return null;
  return (
    <span
      className="os-surface-row-badge account-key-posture"
      role="status"
      aria-label={label}
    >
      {label}
    </span>
  );
}
