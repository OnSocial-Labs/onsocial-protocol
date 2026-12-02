'use client';

import {
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react';
import {
  AmountField,
  AmountFieldMetaRow,
  TokenIcon,
} from '@onsocial/ui';
import {
  BOOST_MIN_LOCK_SOCIAL_LABEL,
  formatYoctoSocialParts,
} from '@/features/boost/boost-position';
import { formatSocialCompact } from '@/lib/format-social-balance';
import { SOCIAL_SPEND_AMOUNT_INPUT_DECIMALS } from '@/lib/social-spend-profile';

export const BOOST_LIVE_COUNTER_FRACTION_DIGITS = 4;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * One body. The clip eases between the two content heights — the same
 * measured fold as a post preview. The words are not translated, and the
 * previous mode is not left on screen underneath.
 */
export function BoostModeSlot({
  mode,
  children,
}: {
  mode: string;
  children: ReactNode;
}) {
  const clipRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef(mode);
  const heightRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const clip = clipRef.current;
    const inner = innerRef.current;
    if (!clip || !inner) return;

    const next = inner.scrollHeight;
    const modeChanged = modeRef.current !== mode;
    modeRef.current = mode;

    if (!modeChanged || prefersReducedMotion() || heightRef.current == null) {
      clip.style.height = 'auto';
      heightRef.current = next;
      return;
    }

    const from = clip.style.height.endsWith('px')
      ? clip.getBoundingClientRect().height
      : heightRef.current;
    if (Math.abs(from - next) < 1) {
      clip.style.height = 'auto';
      heightRef.current = next;
      return;
    }

    clip.style.transition = 'none';
    clip.style.height = `${from}px`;
    void clip.offsetHeight;
    clip.style.transition = '';
    clip.style.height = `${next}px`;
    heightRef.current = next;

    const done = (event: TransitionEvent) => {
      if (event.target !== clip || event.propertyName !== 'height') return;
      clip.style.height = 'auto';
      heightRef.current = inner.scrollHeight;
    };
    clip.addEventListener('transitionend', done);
    return () => clip.removeEventListener('transitionend', done);
  }, [mode]);

  return (
    <div ref={clipRef} className="portfolio-boost-mode-clip os-reveal-clip">
      <div ref={innerRef} className="portfolio-boost-mode-layer">
        {children}
      </div>
    </div>
  );
}

/**
 * Standing-style shimmer for the position body only. Network pulse mounts
 * once outside the load gate so Boosters / Locked / Pool / Rate never remount.
 */
export function BoostSheetLoadingSkeleton() {
  return (
    <div
      className="portfolio-boost-view"
      role="status"
      aria-label="Loading boost"
    >
      <section className="portfolio-boost-collect" aria-hidden>
        <span className="standing-row-shimmer portfolio-boost-shimmer-eyebrow" />
        <span className="standing-row-shimmer portfolio-boost-shimmer-amount" />
        <span className="standing-row-shimmer portfolio-boost-shimmer-rate" />
      </section>
      <div className="portfolio-boost-mode-row" aria-hidden>
        <span className="standing-row-shimmer portfolio-boost-shimmer-chip" />
        <span className="standing-row-shimmer portfolio-boost-shimmer-chip" />
        <span className="standing-row-shimmer portfolio-boost-shimmer-chip" />
      </div>
      <section className="portfolio-boost-summary" aria-hidden>
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="portfolio-boost-summary-row">
            <span className="standing-row-shimmer portfolio-boost-shimmer-label" />
            <span className="standing-row-shimmer portfolio-boost-shimmer-value" />
          </div>
        ))}
      </section>
    </div>
  );
}

/**
 * Live counter — portal `LiveClaimableAmount` pattern: mono digits, each
 * fraction digit in a fixed 1ch slot so ticks never reflow.
 */
export function BoostLiveClaimableAmount({
  valueYocto,
  celebrating = false,
}: {
  valueYocto: bigint;
  /** Soft blur under the floating +amount chip (portal collect beat). */
  celebrating?: boolean;
}) {
  const { whole, fraction, full } = formatYoctoSocialParts(
    valueYocto,
    BOOST_LIVE_COUNTER_FRACTION_DIGITS
  );

  return (
    <p
      className={`portfolio-boost-collect-amount${celebrating ? ' is-celebrating' : ''}`}
      aria-label={`${full} SOCIAL ready to collect`}
      aria-hidden={celebrating || undefined}
    >
      <span className="portfolio-boost-collect-amount-inner" aria-hidden>
        <span className="portfolio-boost-collect-whole">{whole}</span>
        <span className="portfolio-boost-collect-point">.</span>
        <span
          className="portfolio-boost-collect-fraction"
          style={{ minWidth: `${BOOST_LIVE_COUNTER_FRACTION_DIGITS}ch` }}
        >
          {fraction.split('').map((digit, index) => (
            <span
              key={`fraction-${index}`}
              className="portfolio-boost-collect-digit"
            >
              {digit}
            </span>
          ))}
        </span>
      </span>
    </p>
  );
}

export function BoostAmountField({
  amountInput,
  onAmountInput,
  onMax,
  balanceYocto,
  tokenIconSrc,
  disabled,
  availableLabel,
}: {
  amountInput: string;
  onAmountInput: (raw: string) => void;
  onMax: () => void;
  balanceYocto: bigint | null;
  tokenIconSrc: string | null;
  disabled: boolean;
  /** Override the meta line (DAO uses Treasury … available). */
  availableLabel?: string | null;
}) {
  const meta =
    availableLabel !== undefined
      ? availableLabel
      : balanceYocto != null
        ? `${formatSocialCompact(balanceYocto)} available`
        : null;
  return (
    <>
      <AmountField
        value={amountInput}
        onValueChange={onAmountInput}
        maxDecimals={SOCIAL_SPEND_AMOUNT_INPUT_DECIMALS}
        placeholder={BOOST_MIN_LOCK_SOCIAL_LABEL}
        aria-label="Amount in SOCIAL"
        unit="SOCIAL"
        unitIcon={<TokenIcon src={tokenIconSrc} label="SOCIAL" />}
        disabled={disabled}
      />
      <AmountFieldMetaRow
        tone="support"
        max={{
          onClick: onMax,
          disabled: balanceYocto == null || balanceYocto === 0n,
        }}
        disabled={disabled}
        meta={meta}
      />
    </>
  );
}

