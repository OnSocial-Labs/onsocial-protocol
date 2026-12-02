'use client';

import { PROTOCOL_EDITABLE_PERMISSIONS } from '@/features/protocol/protocol-policy';

/**
 * Multi-select DAO permissions — wallet Safe mode switch rows (not checkboxes).
 */
export function ProtocolPermissionToggles({
  selected,
  onChange,
  disabled = false,
  lockSole = false,
}: {
  selected: readonly string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  /** Keep at least one permission on (update_permissions). */
  lockSole?: boolean;
}) {
  return (
    <div
      className="account-action-toggles"
      role="group"
      aria-label="Permissions"
    >
      {PROTOCOL_EDITABLE_PERMISSIONS.map((option) => {
        const on = selected.includes(option.id);
        const sole =
          lockSole &&
          on &&
          selected.length === 1 &&
          selected[0] === option.id;
        return (
          <button
            key={option.id}
            type="button"
            className="account-action-toggle os-disabled-ink"
            role="switch"
            aria-checked={on}
            disabled={disabled || sole}
            onClick={() => {
              onChange(
                on
                  ? selected.filter((id) => id !== option.id)
                  : [...selected, option.id]
              );
            }}
          >
            <span className="account-action-toggle-copy">
              <span className="account-action-toggle-label">{option.label}</span>
            </span>
            <span
              className={`account-safe-mode-switch${on ? ' is-on' : ''}`}
              aria-hidden
            />
          </button>
        );
      })}
    </div>
  );
}
