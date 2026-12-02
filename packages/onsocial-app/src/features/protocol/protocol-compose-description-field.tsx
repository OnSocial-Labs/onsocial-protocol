'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import { osFieldBorderedClassName } from '@onsocial/ui';
import type { ProtocolCreateKind } from '@/features/protocol/protocol-create';
import {
  protocolCreateDescriptionLabel,
  protocolCreateDescriptionPlaceholder,
} from '@/features/protocol/protocol-create-compose';
import {
  getBoundedNoteFieldCounter,
  isBoundedNoteReady,
  POLICY_PROPOSAL_DESCRIPTION_LIMITS,
  PROPOSAL_DESCRIPTION_LIMITS,
  type BoundedNoteLimits,
} from '@/lib/bounded-note-field';

function ProtocolBoundedDescriptionField({
  id,
  label,
  value,
  placeholder,
  limits,
  rows,
  requireMin,
  onValueChange,
  disabled = false,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  limits: BoundedNoteLimits;
  rows: number;
  /** Create requires min length; Settings policy rationale does not. */
  requireMin: boolean;
  onValueChange: (value: string) => void;
  disabled?: boolean;
}) {
  const counter = useMemo(
    () => getBoundedNoteFieldCounter(value, limits),
    [limits, value]
  );
  const ready = isBoundedNoteReady(value, limits);
  const showCounter = counter.length > 0;
  const showUnderMin =
    requireMin &&
    !ready &&
    value.trim().length > 0 &&
    !counter.invalidCharacters;
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    /* Grow with content; the sheet body scrolls (no nested field scroll). */
    el.style.height = '0px';
    el.style.height = `${el.scrollHeight}px`;
    el.style.overflowY = 'hidden';
  }, [value, showCounter, ready, rows]);

  return (
    <label className="guild-field protocol-compose-description">
      <span>{label}</span>
      <span className="protocol-compose-description-shell">
        <textarea
          ref={textareaRef}
          id={id}
          rows={rows}
          value={value}
          maxLength={limits.max}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={
            (!ready && value.trim().length > 0) || counter.invalidCharacters
              ? true
              : undefined
          }
          className={[
            osFieldBorderedClassName,
            showCounter ? 'has-counter' : '',
            counter.invalidCharacters ? 'is-invalid-chars' : '',
            showUnderMin ? 'is-under-min' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
        {showCounter ? (
          <span
            className={[
              'protocol-compose-description-counter',
              counter.className,
            ]
              .filter(Boolean)
              .join(' ')}
            aria-hidden
          >
            {counter.label}
          </span>
        ) : null}
      </span>
    </label>
  );
}

export function ProtocolComposeDescriptionField({
  id,
  kind,
  value,
  roleId = '',
  onValueChange,
  disabled = false,
}: {
  id: string;
  kind: ProtocolCreateKind;
  value: string;
  roleId?: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <ProtocolBoundedDescriptionField
      id={id}
      label={protocolCreateDescriptionLabel(kind)}
      value={value}
      placeholder={protocolCreateDescriptionPlaceholder(kind, { roleId })}
      limits={PROPOSAL_DESCRIPTION_LIMITS}
      rows={kind === 'signal' ? 3 : 2}
      requireMin
      onValueChange={onValueChange}
      disabled={disabled}
    />
  );
}

/** Settings rationale — same shell/counter; empty stays valid (optional). */
export function ProtocolPolicyDescriptionField({
  id,
  value,
  onValueChange,
  disabled = false,
}: {
  id: string;
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <ProtocolBoundedDescriptionField
      id={id}
      label="Description"
      value={value}
      placeholder="Optional rationale"
      limits={POLICY_PROPOSAL_DESCRIPTION_LIMITS}
      rows={2}
      requireMin={false}
      onValueChange={onValueChange}
      disabled={disabled}
    />
  );
}

export function protocolPolicyDescriptionReady(value: string): boolean {
  return isBoundedNoteReady(value, POLICY_PROPOSAL_DESCRIPTION_LIMITS);
}
