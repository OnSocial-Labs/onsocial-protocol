'use client';

import {
  Children,
  Fragment,
  isValidElement,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { Divider, MultiplyIcon } from '@onsocial/ui';

/**
 * Safari does not focus a tapped button, and the sheet returns focus to
 * whatever was focused when it opened. The opener takes focus first.
 */
export function focusOpener(event: MouseEvent<HTMLElement>) {
  event.currentTarget.focus({ preventScroll: true });
}

export function DropCreateExtraList({ children }: { children: ReactNode }) {
  const items = Children.toArray(children);
  return (
    <div className="drop-create-extra-list">
      {/* Slot keys from toArray: a row that hides must not remount the rows after it. */}
      {items.map((child, index) => (
        <Fragment key={isValidElement(child) ? child.key : index}>
          {index > 0 ? <Divider variant="item" /> : null}
          {child}
        </Fragment>
      ))}
    </div>
  );
}

/** Pick-one chips — every single-choice group on the create form. */
export function DropCreateOptions<T extends string>({
  label,
  value,
  options,
  disabled,
  className,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  disabled?: boolean;
  className?: string;
  onChange: (next: T) => void;
}) {
  const current = options.findIndex((option) => option.value === value);
  const hasSelection = current >= 0;

  // Radio-group keys: arrows move the choice, Home/End jump to the ends.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const last = options.length - 1;
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        next = current >= last ? 0 : current + 1;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        next = current <= 0 ? last : current - 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    onChange(options[next].value);
    event.currentTarget
      .querySelectorAll<HTMLButtonElement>('[role="radio"]')
      [next]?.focus();
  };

  return (
    <div
      className={`app-access-options${className ? ` ${className}` : ''}`}
      role="radiogroup"
      aria-label={label}
      onKeyDown={handleKeyDown}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        const tabStop = selected || (index === 0 && !hasSelection);
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={tabStop ? 0 : -1}
            className={`app-access-option os-disabled-ink${
              selected ? ' is-selected' : ''
            }`}
            disabled={disabled}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

const YES_NO_OPTIONS = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
] as const;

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
    <DropCreateOptions
      label={label}
      value={on ? 'yes' : 'no'}
      options={YES_NO_OPTIONS}
      disabled={disabled}
      onChange={(next) => onChange(next === 'yes')}
    />
  );
}

/** A schedule cell with its clear control — Opens, Closes, Event, Access. */
export function DropScheduleCell({
  label,
  value,
  empty,
  clearLabel,
  disabled,
  missing = false,
  onOpen,
  onClear,
}: {
  label: string;
  /** Formatted date, or empty when unset. */
  value: string;
  /** Shown while unset — Optional, Required, Now, No end. */
  empty: string;
  clearLabel: string;
  disabled?: boolean;
  /** A required time still unset after Review was tapped. */
  missing?: boolean;
  onOpen: () => void;
  onClear: () => void;
}) {
  return (
    <div
      className={`drop-schedule-cell${value ? ' has-value' : ''}${
        missing ? ' is-missing' : ''
      }`}
      data-drop-create-missing={missing ? '' : undefined}
    >
      <button
        type="button"
        className="drop-schedule-cell-main"
        disabled={disabled}
        aria-invalid={missing || undefined}
        onClick={(event) => {
          focusOpener(event);
          onOpen();
        }}
      >
        <span className="drop-schedule-cell-label">{label}</span>
        <span className="drop-schedule-cell-value">{value || empty}</span>
      </button>
      {value ? (
        <button
          type="button"
          className="drop-schedule-cell-clear"
          disabled={disabled}
          aria-label={clearLabel}
          onClick={onClear}
        >
          <MultiplyIcon aria-hidden className="drop-schedule-cell-clear-icon" />
        </button>
      ) : null}
    </div>
  );
}

export function DropCreateExtraRow({
  label,
  value,
  disabled,
  missing = false,
  onClick,
}: {
  label: string;
  value: string;
  disabled?: boolean;
  /** A required value still unset after Review was tapped. */
  missing?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`drop-create-extra-row${missing ? ' is-missing' : ''}`}
      disabled={disabled}
      data-drop-create-missing={missing ? '' : undefined}
      aria-invalid={missing || undefined}
      aria-label={`${label}: ${value}`}
      onClick={(event) => {
        focusOpener(event);
        onClick();
      }}
    >
      <span className="drop-create-extra-row-label">{label}</span>
      <span className="drop-create-extra-row-value">{value}</span>
    </button>
  );
}
