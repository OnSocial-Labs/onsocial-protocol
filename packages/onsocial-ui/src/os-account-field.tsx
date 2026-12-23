'use client';

import type { ReactNode, Ref } from 'react';
import { Divider } from './divider.js';
import { osFieldBorderedClassName, osFieldSoftClassName } from './os-field.js';
import { cn } from './cn.js';

export type OsAccountFieldChrome = 'bordered' | 'soft';

export const osAccountFieldClassName = 'os-account-field';

/**
 * Presentational account type-in — leading slot + detail divider + input.
 * Host owns sanitization / on-chain probe / avatar resolution.
 * Pair with `os-account-field.css`. Legacy alias: `.near-account-field`.
 */
export function OsAccountField({
  id,
  value,
  onValueChange,
  disabled = false,
  placeholder,
  chrome = 'bordered',
  statusClass,
  leading,
  'aria-invalid': ariaInvalid,
  'aria-label': ariaLabel,
  readOnly = false,
  className,
  inputClassName,
  inputRef,
}: {
  id: string;
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  placeholder: string;
  chrome?: OsAccountFieldChrome;
  /** e.g. `is-available` / `is-taken` — paints the field's top lip. */
  statusClass?: string;
  /** Permanent leading slot (avatar / shimmer). */
  leading?: ReactNode;
  'aria-invalid'?: boolean;
  'aria-label'?: string;
  readOnly?: boolean;
  className?: string;
  inputClassName?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const chromeClass =
    chrome === 'soft' ? osFieldSoftClassName : osFieldBorderedClassName;

  return (
    <div
      className={cn(
        osAccountFieldClassName,
        'near-account-field',
        chromeClass,
        statusClass,
        className
      )}
    >
      {leading != null ? (
        <span
          className="os-account-field-leading near-account-field-leading"
          aria-hidden
        >
          {leading}
        </span>
      ) : null}
      {leading != null ? (
        <Divider
          orientation="vertical"
          variant="detail"
          className="os-account-field-divider near-account-field-divider"
        />
      ) : null}
      <input
        ref={inputRef}
        id={id}
        type="text"
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        value={value}
        disabled={disabled}
        readOnly={readOnly}
        placeholder={placeholder}
        aria-invalid={ariaInvalid}
        aria-label={ariaLabel}
        className={inputClassName}
        onChange={(event) => {
          if (readOnly) return;
          onValueChange(event.target.value);
        }}
      />
    </div>
  );
}
