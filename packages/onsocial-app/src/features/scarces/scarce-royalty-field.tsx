'use client';

import { useCallback, useState } from 'react';
import { AmountField } from '@onsocial/ui';
import {
  MAX_ROYALTY_BPS,
  ROYALTY_PRESETS,
  formatRoyaltyPercent,
  formatRoyaltySplitChipValue,
  scarceRoyaltyHint,
  normalizeCustomRoyaltyInput,
  parseCustomRoyaltyBps,
  royaltySplitIsDefault,
  type RoyaltySplitShare,
} from '@/features/scarces/scarce-royalty';
import { ScarceRoyaltySplitSheet } from '@/features/scarces/scarce-royalty-split-sheet';
import { fallbackLabel } from '@/lib/profile-display';

/**
 * Shared resale royalty chips (None / 5 / 10 / 15 / Custom) used by list-from-post
 * and create-drop. Optional split sheet when a primary account is provided.
 */
export function ScarceRoyaltyField({
  royaltyBps,
  isCustomRoyalty,
  customRoyaltyInput,
  pending = false,
  hubCommission = false,
  hubRoyaltyBps,
  primaryAccountId,
  shares,
  onSharesChange,
  splitZIndex = 60,
  onRoyaltyBpsChange,
  onCustomRoyaltyChange,
  onCustomToggle,
  hideLabel = false,
}: {
  royaltyBps: number;
  isCustomRoyalty: boolean;
  customRoyaltyInput: string;
  pending?: boolean;
  /** First sale may also pay a hub commission. */
  hubCommission?: boolean;
  /** Resale cut the hub adds on top. */
  hubRoyaltyBps?: number;
  /** Wallet that owns the default 100% share (signer / post author). */
  primaryAccountId?: string;
  shares?: RoyaltySplitShare[];
  onSharesChange?: (next: RoyaltySplitShare[]) => void;
  splitZIndex?: number;
  onRoyaltyBpsChange: (bps: number) => void;
  onCustomRoyaltyChange: (raw: string) => void;
  onCustomToggle: (custom: boolean) => void;
  /** Hide the Resale royalty heading — create-drop waits behind Set a royalty. */
  hideLabel?: boolean;
}) {
  const customRoyaltyBps = parseCustomRoyaltyBps(customRoyaltyInput);
  const resolvedRoyaltyBps = isCustomRoyalty ? customRoyaltyBps : royaltyBps;
  const splitEnabled =
    Boolean(primaryAccountId?.trim()) &&
    typeof onSharesChange === 'function' &&
    Array.isArray(shares);
  const activeShares = shares ?? [];
  const isSplit =
    splitEnabled &&
    resolvedRoyaltyBps != null &&
    resolvedRoyaltyBps > 0 &&
    !royaltySplitIsDefault(activeShares, primaryAccountId ?? '');

  const customIncomplete = isCustomRoyalty && customRoyaltyBps == null;
  const defaultHint = customIncomplete
    ? null
    : scarceRoyaltyHint({
        royaltyBps: resolvedRoyaltyBps,
        isSplit,
        splitCount: activeShares.length,
        hubCommission,
        hubRoyaltyBps,
      });

  const [splitOpen, setSplitOpen] = useState(false);
  const [splitClosing, setSplitClosing] = useState(false);
  const [splitSession, setSplitSession] = useState(0);
  const canShowSplit =
    splitEnabled && resolvedRoyaltyBps != null && resolvedRoyaltyBps > 0;
  const splitSheetOpen = canShowSplit && splitOpen && !splitClosing;

  const requestSplitClose = useCallback(() => {
    setSplitClosing(true);
  }, []);

  const handleSplitClosed = useCallback(() => {
    setSplitClosing(false);
    setSplitOpen(false);
  }, []);

  const openSplit = useCallback(() => {
    setSplitSession((value) => value + 1);
    setSplitClosing(false);
    setSplitOpen(true);
  }, []);

  const selectPreset = useCallback(
    (bps: number) => {
      onRoyaltyBpsChange(bps);
      onCustomToggle(false);
      if (bps <= 0) {
        setSplitOpen(false);
        setSplitClosing(false);
      }
    },
    [onCustomToggle, onRoyaltyBpsChange]
  );

  const applyCustomRoyaltyInput = useCallback(
    (raw: string) => {
      const next = normalizeCustomRoyaltyInput(raw);
      if (!next) {
        onCustomRoyaltyChange('');
        return;
      }
      if (next.endsWith('.')) {
        onCustomRoyaltyChange(
          Number(next.slice(0, -1)) <= MAX_ROYALTY_BPS / 100
            ? next
            : customRoyaltyInput
        );
        return;
      }
      const bps = parseCustomRoyaltyBps(next);
      onCustomRoyaltyChange(
        bps == null ? customRoyaltyInput : formatRoyaltyPercent(bps)
      );
    },
    [customRoyaltyInput, onCustomRoyaltyChange]
  );

  const chipValue = formatRoyaltySplitChipValue(
    activeShares,
    primaryAccountId ?? '',
    fallbackLabel
  );

  return (
    <div className="scarce-royalty-field">
      {hideLabel ? null : (
        <p className="scarce-mood-picker-label">Resale royalty</p>
      )}
      <div
        className="app-storage-presets"
        role="group"
        aria-label="Resale royalty"
      >
        {ROYALTY_PRESETS.map((preset) => (
          <button
            key={preset.bps}
            type="button"
            className={`os-surface-chip${
              !isCustomRoyalty && royaltyBps === preset.bps
                ? ' is-selected'
                : ''
            }`}
            aria-pressed={!isCustomRoyalty && royaltyBps === preset.bps}
            disabled={pending}
            onClick={() => selectPreset(preset.bps)}
          >
            {preset.percent === 0 ? 'None' : `${preset.percent}%`}
          </button>
        ))}
        <button
          type="button"
          className={`os-surface-chip${isCustomRoyalty ? ' is-selected' : ''}`}
          aria-pressed={isCustomRoyalty}
          disabled={pending}
          onClick={() => onCustomToggle(true)}
        >
          {isCustomRoyalty && customRoyaltyBps != null
            ? `Custom · ${formatRoyaltyPercent(customRoyaltyBps)}%`
            : 'Custom'}
        </button>
      </div>
      {isCustomRoyalty ? (
        <AmountField
          value={customRoyaltyInput}
          onValueChange={applyCustomRoyaltyInput}
          maxDecimals={1}
          placeholder="0–50"
          aria-label="Custom resale royalty percentage from 0 to 50"
          unit="%"
          disabled={pending}
        />
      ) : null}

      {canShowSplit ? (
        <div className="app-storage-presets os-choice-chip-row">
          <button
            type="button"
            className={`os-surface-chip os-choice-chip${
              splitSheetOpen || isSplit ? ' is-selected' : ''
            }`}
            disabled={pending}
            aria-haspopup="dialog"
            aria-expanded={splitSheetOpen}
            aria-label={`Royalty split: ${chipValue}`}
            onClick={openSplit}
          >
            <span className="os-choice-chip-label">Split</span>
            <span className="os-choice-chip-value">{chipValue}</span>
          </button>
        </div>
      ) : null}

      {defaultHint ? (
        <p className="profile-support-hint scarce-royalty-hint">
          {defaultHint}
        </p>
      ) : null}

      {canShowSplit &&
      primaryAccountId &&
      typeof onSharesChange === 'function' ? (
        <ScarceRoyaltySplitSheet
          key={splitSession}
          open={splitSheetOpen}
          onClose={requestSplitClose}
          onClosed={handleSplitClosed}
          totalBps={resolvedRoyaltyBps}
          primaryAccountId={primaryAccountId}
          shares={
            activeShares.length > 0
              ? activeShares
              : [{ accountId: primaryAccountId, percent: 100 }]
          }
          onSharesChange={onSharesChange}
          pending={pending}
          zIndex={splitZIndex}
        />
      ) : null}
    </div>
  );
}
