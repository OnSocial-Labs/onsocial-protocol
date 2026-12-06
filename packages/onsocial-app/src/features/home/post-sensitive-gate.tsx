'use client';

import { useState, type ReactNode } from 'react';
import { EyeOffIcon, OsIconAction } from '@onsocial/ui';
import { OsChipAction } from '@/lib/os-chip-action';
import {
  resolveSensitiveGateMode,
  sensitiveGateLabel,
  type PostContentLabels,
} from '@/lib/post-content-labels';

/**
 * When Safe mode is on:
 * - spoilers and text-only NSFW hide behind Show
 * - NSFW with visual media blurs in place until Show
 * When Safe mode is off (or after reveal), label chips sit above the content;
 * eye-off tucks the body again without leaving the card.
 */
export function PostSensitiveGate({
  labels,
  safeMode,
  children,
  compact = false,
  hasVisualMedia = false,
}: {
  labels: PostContentLabels;
  safeMode: boolean;
  children: ReactNode;
  /** Quote insets / reply targets — shorter chrome. */
  compact?: boolean;
  /** Photo / video / cover — blur instead of hide for NSFW. */
  hasVisualMedia?: boolean;
}) {
  const [revealed, setRevealed] = useState(false);
  const mode = resolveSensitiveGateMode(
    labels,
    safeMode,
    revealed,
    hasVisualMedia
  );

  if (mode === 'passthrough') {
    return <>{children}</>;
  }

  const reveal = () => setRevealed(true);
  const conceal = (event: {
    preventDefault(): void;
    stopPropagation(): void;
  }) => {
    event.preventDefault();
    event.stopPropagation();
    setRevealed(false);
  };

  const showChip = (
    <OsChipAction onClick={reveal} aria-label="Show content">
      Show
    </OsChipAction>
  );

  if (mode === 'blur') {
    return (
      <div
        className={`post-sensitive-blur${compact ? ' is-compact' : ''}`}
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="post-sensitive-blur-content" aria-hidden>
          {children}
        </div>
        <div className="post-sensitive-blur-overlay">
          <p className="post-sensitive-gate-label">{sensitiveGateLabel(labels)}</p>
          {showChip}
        </div>
      </div>
    );
  }

  if (mode === 'hide') {
    return (
      <div
        className={`post-sensitive-gate${compact ? ' is-compact' : ''}`}
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <p className="post-sensitive-gate-label">{sensitiveGateLabel(labels)}</p>
        {showChip}
      </div>
    );
  }

  return (
    <div className="post-sensitive-content">
      <div
        className="post-sensitive-badges"
        aria-label="Content labels"
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {labels.nsfw ? <span className="post-sensitive-badge">NSFW</span> : null}
        {labels.contentWarning ? (
          <span className="post-sensitive-badge">{labels.contentWarning}</span>
        ) : null}
        {safeMode ? (
          <OsIconAction
            className="post-sensitive-conceal"
            ariaLabel="Hide content"
            onClick={conceal}
          >
            <EyeOffIcon className="post-sensitive-conceal-icon" aria-hidden />
          </OsIconAction>
        ) : null}
      </div>
      {children}
    </div>
  );
}
