'use client';

import { useEffect, useRef, useState } from 'react';
import { AmountField, OsActionDrawerConfirm } from '@onsocial/ui';
import { fetchCollectionRedeemAttendance } from '@/features/scarces/ticket-attendance';
import {
  dollarStickerLabel,
  fetchNearUsdQuote,
  yoctoForUsd,
} from '@/features/scarces/dollar-price';
import {
  DEFAULT_REFUND_CLAIM_DAYS,
  DROP_CANCEL_NEAR_INPUT_DECIMALS,
  MIN_REFUND_CLAIM_DAYS,
  dropCancelApplyQuotedNear,
  dropCancelHasDollarAsk,
  dropCancelNearInputFromYocto,
  dropCancelNearSeedFromAsk,
  refundPoolDepositNearLabel,
  refundableTokenCount,
} from '@/features/scarces/drop-refund';
import { dropCancelConfirmCopy } from '@/lib/drop-cancel-confirm-copy';

interface DropCancelConfirmPanelProps {
  collectionId: string;
  title?: string | null;
  minted: number;
  /** NEAR ask hint — prefill when the drop is not dollar-priced. */
  priceNear?: string | null;
  /** Dollar ask (`usd_e6`) — soft-prefill NEAR from the same indicative quote as buy. */
  usdE6?: string | null;
  pending?: boolean;
  onConfirm: (input: {
    refundPerTokenNear: string;
    claimDays: number;
    refundableCount: number;
  }) => void;
  onCancel: () => void;
}

function normalizeNearInput(raw: string): string {
  const trimmed = raw.trim().replace(/,/g, '');
  if (!trimmed) return '';
  if (!/^\d+(\.\d*)?$/.test(trimmed)) return '';
  return trimmed;
}

/** Cancel-drop form body for ActionDrawer — amount + claim window. */
export function DropCancelConfirmPanel({
  collectionId,
  title,
  minted,
  priceNear = null,
  usdE6 = null,
  pending = false,
  onConfirm,
  onCancel,
}: DropCancelConfirmPanelProps) {
  const dollarAsk = dropCancelHasDollarAsk(usdE6);
  const askDollarLabel = dollarStickerLabel(usdE6);
  const [refundNear, setRefundNear] = useState(() =>
    dropCancelNearSeedFromAsk({ priceNear, usdE6 })
  );
  const [nearPristine, setNearPristine] = useState(true);
  const nearPristineRef = useRef(true);
  const [claimDays, setClaimDays] = useState(String(DEFAULT_REFUND_CLAIM_DAYS));
  const [fullyRedeemed, setFullyRedeemed] = useState(0);
  const [attendanceReady, setAttendanceReady] = useState(false);
  const [usdQuoteState, setUsdQuoteState] = useState<
    'idle' | 'loading' | 'ready' | 'failed'
  >(() => (dollarAsk ? 'loading' : 'idle'));

  useEffect(() => {
    let cancelled = false;
    void fetchCollectionRedeemAttendance(collectionId)
      .then((stats) => {
        if (cancelled) return;
        setFullyRedeemed(stats?.fullyRedeemedCount ?? 0);
        setAttendanceReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setFullyRedeemed(0);
          setAttendanceReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [collectionId]);

  useEffect(() => {
    if (!dollarAsk || !usdE6 || !/^\d+$/.test(usdE6)) {
      setUsdQuoteState('idle');
      return;
    }
    let cancelled = false;
    setUsdQuoteState('loading');
    void fetchNearUsdQuote()
      .then((quote) => {
        if (cancelled) return;
        const yocto = yoctoForUsd(BigInt(usdE6), quote.price, quote.expo);
        const seeded = dropCancelNearInputFromYocto(yocto);
        if (!seeded) {
          setUsdQuoteState('failed');
          return;
        }
        const applied = dropCancelApplyQuotedNear({
          pristine: nearPristineRef.current,
          quotedNear: seeded,
        });
        if (applied != null) setRefundNear(applied);
        setUsdQuoteState('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setUsdQuoteState('failed');
      });
    return () => {
      cancelled = true;
    };
  }, [dollarAsk, usdE6]);

  const refundable = refundableTokenCount(minted, fullyRedeemed);
  const normalizedNear = normalizeNearInput(refundNear);
  const daysNum = Number.parseInt(claimDays, 10);
  const claimDaysSafe = Number.isFinite(daysNum)
    ? Math.max(MIN_REFUND_CLAIM_DAYS, daysNum)
    : DEFAULT_REFUND_CLAIM_DAYS;
  const depositLabel = normalizedNear
    ? refundPoolDepositNearLabel(normalizedNear, refundable)
    : '0';
  const poolPending =
    dollarAsk && usdQuoteState === 'loading' && nearPristine;

  const copy = dropCancelConfirmCopy({
    title,
    refundableCount: refundable,
    depositNearLabel: depositLabel,
    claimDays: claimDaysSafe,
    poolPending,
  });

  const nearOk =
    normalizedNear !== '' && Number.parseFloat(normalizedNear) >= 0;
  const daysOk = Number.isFinite(daysNum) && daysNum >= MIN_REFUND_CLAIM_DAYS;
  const canSubmit = attendanceReady && nearOk && daysOk && !pending;

  const refundMeta =
    dollarAsk && usdQuoteState === 'loading'
      ? 'Getting NEAR price…'
      : dollarAsk && usdQuoteState === 'failed' && askDollarLabel
        ? `Enter NEAR — ask was ${askDollarLabel}`
        : askDollarLabel
          ? `Ask ${askDollarLabel}`
          : '\u00a0';

  return (
    <OsActionDrawerConfirm
      body={copy.body}
      confirmLabel={copy.confirmLabel}
      cancelLabel="Keep minting"
      pending={pending}
      pendingLabel="Canceling…"
      variant="danger"
      confirmDisabled={!canSubmit}
      onConfirm={() => {
        if (!canSubmit || !normalizedNear) return;
        onConfirm({
          refundPerTokenNear: normalizedNear,
          claimDays: claimDaysSafe,
          refundableCount: refundable,
        });
      }}
      onCancel={onCancel}
    >
      <p className="drop-cancel-meta drop-cancel-meta--seat">{refundMeta}</p>
      <div className="drop-cancel-field">
        <span className="drop-cancel-field-label">Refund per ticket (NEAR)</span>
        <AmountField
          aria-label="Refund per ticket in NEAR"
          value={refundNear}
          onValueChange={(next) => {
            nearPristineRef.current = false;
            setNearPristine(false);
            setRefundNear(next);
          }}
          maxDecimals={DROP_CANCEL_NEAR_INPUT_DECIMALS}
          unit="NEAR"
          placeholder="0"
          disabled={pending}
        />
      </div>
      <div className="drop-cancel-field">
        <span className="drop-cancel-field-label">
          Claim window (min {MIN_REFUND_CLAIM_DAYS})
        </span>
        <AmountField
          aria-label="Claim window in days"
          value={claimDays}
          onValueChange={setClaimDays}
          maxDecimals={0}
          unit="days"
          placeholder={String(DEFAULT_REFUND_CLAIM_DAYS)}
          disabled={pending}
          invalid={claimDays.trim() !== '' && !daysOk}
        />
      </div>
      <p className="drop-cancel-meta drop-cancel-meta--seat">
        {!attendanceReady
          ? 'Checking redeem totals…'
          : refundable === 0
            ? 'Refundable tickets: 0'
            : `Refundable tickets: ${refundable} · Pool ${depositLabel} NEAR`}
      </p>
    </OsActionDrawerConfirm>
  );
}
