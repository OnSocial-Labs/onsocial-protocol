'use client';

import { Children, Fragment, type ReactNode } from 'react';
import { Divider } from '@onsocial/ui';

export function DropCreateExtraList({ children }: { children: ReactNode }) {
  const items = Children.toArray(children);
  return (
    <div className="drop-create-extra-list">
      {items.map((child, index) => (
        <Fragment key={index}>
          {index > 0 ? <Divider variant="item" /> : null}
          {child}
        </Fragment>
      ))}
    </div>
  );
}

/** Yes / No chips — the same pair the extra sheets use. */
export function DropCreateChoice({
  label,
  on,
  disabled,
  onChange,
}: {
  label: string;
  on: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="app-access-options" role="radiogroup" aria-label={label}>
      <button
        type="button"
        role="radio"
        aria-checked={on}
        className={`app-access-option os-disabled-ink${on ? ' is-selected' : ''}`}
        disabled={disabled}
        onClick={() => onChange(true)}
      >
        Yes
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={!on}
        className={`app-access-option os-disabled-ink${
          !on ? ' is-selected' : ''
        }`}
        disabled={disabled}
        onClick={() => onChange(false)}
      >
        No
      </button>
    </div>
  );
}

export function DropCreateExtraRow({
  label,
  value,
  disabled,
  onClick,
}: {
  label: string;
  value: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="drop-create-extra-row"
      disabled={disabled}
      aria-label={`${label}: ${value}`}
      onClick={onClick}
    >
      <span className="drop-create-extra-row-label">{label}</span>
      <span className="drop-create-extra-row-value">{value}</span>
    </button>
  );
}
