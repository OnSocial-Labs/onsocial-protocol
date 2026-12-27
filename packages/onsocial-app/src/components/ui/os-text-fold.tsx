'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { useOsReveal } from '@onsocial/ui';

/** Closed peek height from line metrics. */
export function textFoldPeekPx(
  lineHeight: number,
  closedLines: number
): number {
  return Math.ceil(lineHeight * closedLines);
}

/** True when full content exceeds the closed peek by more than 1px. */
export function textFoldOverflows(
  scrollHeight: number,
  peekPx: number
): boolean {
  return scrollHeight > peekPx + 1;
}

function resolveLineHeight(style: CSSStyleDeclaration): number {
  let lineHeight = Number.parseFloat(style.lineHeight);
  if (!Number.isFinite(lineHeight) || lineHeight <= 0) {
    lineHeight = Number.parseFloat(style.fontSize) * 1.5;
  }
  return lineHeight;
}

function setHostVar(host: HTMLElement, name: string, value: string) {
  if (host.style.getPropertyValue(name) === value) return;
  host.style.setProperty(name, value);
}

type CappedFoldRead = {
  host: HTMLElement;
  scrollHeight: number;
  overflows: boolean;
};

type CappedFoldJob = {
  read: () => CappedFoldRead | null;
  write: (read: CappedFoldRead) => void;
};

const cappedFoldJobs = new Set<CappedFoldJob>();
let cappedFoldFrame = 0;

/** One layout pass for every capped fold that mounted or resized this frame. */
function flushCappedFoldMeasures() {
  cappedFoldFrame = 0;
  const jobs = [...cappedFoldJobs];
  cappedFoldJobs.clear();
  const reads = jobs.map((job) => job.read());
  for (let i = 0; i < jobs.length; i += 1) {
    const read = reads[i];
    if (read) jobs[i]!.write(read);
  }
}

function scheduleCappedFoldMeasure(job: CappedFoldJob) {
  cappedFoldJobs.add(job);
  if (cappedFoldFrame) return;
  cappedFoldFrame = requestAnimationFrame(flushCappedFoldMeasures);
}

function cancelCappedFoldMeasure(job: CappedFoldJob) {
  cappedFoldJobs.delete(job);
}

/**
 * One body, peeked then opened with the shared post fold (`useOsReveal`).
 * Short copy stays at its own height. Longer copy clips to `closedLines`
 * until `open`, and the lines already on screen do not reflow.
 *
 * Layout measure runs on mount, when `contentKey` / fold constraints change,
 * and when the inner box resizes — not on every parent redraw.
 */
export function OsTextFold({
  open,
  closedLines,
  capped = false,
  contentKey,
  onOverflow,
  children,
}: {
  open: boolean;
  closedLines: number;
  /** Cap at `closedLines` before measure. Short copy keeps its own height. */
  capped?: boolean;
  /**
   * Remeasure when this identity changes (post body text). Parent redraws
   * alone must not force layout; box size changes still use ResizeObserver.
   */
  contentKey?: string | number;
  onOverflow?: (overflows: boolean) => void;
  children: ReactNode;
}) {
  const {
    hostRef,
    clipRef: clipElementRef,
    innerRef: innerElementRef,
    measure,
  } = useOsReveal<HTMLDivElement>();
  const clipRef = clipElementRef as RefObject<HTMLDivElement | null>;
  const innerRef = innerElementRef as RefObject<HTMLDivElement | null>;

  const onOverflowRef = useRef(onOverflow);
  const lastOverflowRef = useRef<boolean | null>(null);
  const lastScrollHeightRef = useRef<number | null>(null);
  const cappedRef = useRef(capped);
  const closedLinesRef = useRef(closedLines);

  useEffect(() => {
    onOverflowRef.current = onOverflow;
  }, [onOverflow]);

  const readCapped = useCallback((): CappedFoldRead | null => {
    const host = hostRef.current;
    const inner = innerRef.current;
    if (!host || !inner) return null;
    const scrollHeight = inner.scrollHeight;
    const text =
      inner.firstElementChild instanceof HTMLElement
        ? inner.firstElementChild
        : inner;
    const lineHeight = resolveLineHeight(getComputedStyle(text));
    const peekPx = textFoldPeekPx(lineHeight, closedLinesRef.current);
    return {
      host,
      scrollHeight,
      overflows: textFoldOverflows(scrollHeight, peekPx),
    };
  }, [hostRef, innerRef]);

  const writeCapped = useCallback((read: CappedFoldRead) => {
    const { host, scrollHeight, overflows } = read;
    // Capped folds keep the CSS `--os-fold-lines` seat on first paint.
    // Measure only drives open height + overflow ink — never rewrite the
    // closed seat (px vs em mismatch) or flip it to `auto`.
    const openPx = Math.ceil(scrollHeight);
    if (host.style.getPropertyValue('--os-reveal-closed')) {
      host.style.removeProperty('--os-reveal-closed');
    }
    setHostVar(host, '--os-reveal-open', `${openPx}px`);
    lastScrollHeightRef.current = scrollHeight;
    if (lastOverflowRef.current !== overflows) {
      lastOverflowRef.current = overflows;
      onOverflowRef.current?.(overflows);
    }
  }, []);

  const readCappedRef = useRef(readCapped);
  const writeCappedRef = useRef(writeCapped);
  const cappedJobRef = useRef<CappedFoldJob | null>(null);

  useLayoutEffect(() => {
    cappedRef.current = capped;
    closedLinesRef.current = closedLines;
    readCappedRef.current = readCapped;
    writeCappedRef.current = writeCapped;
    cappedJobRef.current ??= {
      read: () => readCappedRef.current(),
      write: (read) => writeCappedRef.current(read),
    };
  });

  const sync = useCallback(() => {
    const host = hostRef.current;
    const clip = clipRef.current;
    const inner = innerRef.current;
    if (!host || !clip || !inner) return;

    const scrollHeight = inner.scrollHeight;
    const text =
      inner.firstElementChild instanceof HTMLElement
        ? inner.firstElementChild
        : inner;
    const lineHeight = resolveLineHeight(getComputedStyle(text));
    const peekPx = textFoldPeekPx(lineHeight, closedLines);
    const overflows = textFoldOverflows(scrollHeight, peekPx);

    measure({ closedPx: peekPx });
    if (!overflows) {
      setHostVar(host, '--os-reveal-closed', 'auto');
      setHostVar(host, '--os-reveal-open', 'auto');
    }

    lastScrollHeightRef.current = scrollHeight;
    if (lastOverflowRef.current !== overflows) {
      lastOverflowRef.current = overflows;
      onOverflowRef.current?.(overflows);
    }
  }, [closedLines, clipRef, hostRef, innerRef, measure]);

  useLayoutEffect(() => {
    lastOverflowRef.current = null;
    lastScrollHeightRef.current = null;
    // Capped folds already have the CSS closed seat. Measuring before paint
    // on the tap that opens a post is a long task; the overflow ink can
    // settle on the next frame. Window slides mount several folds at once,
    // so they share that frame instead of measuring one card at a time.
    if (capped) {
      const job =
        cappedJobRef.current ??
        ({
          read: () => readCappedRef.current(),
          write: (read) => writeCappedRef.current(read),
        } satisfies CappedFoldJob);
      cappedJobRef.current = job;
      scheduleCappedFoldMeasure(job);
      return () => cancelCappedFoldMeasure(job);
    }
    sync();
  }, [contentKey, capped, closedLines, sync]);

  useEffect(() => {
    const inner = innerRef.current;
    if (!inner || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const height = inner.scrollHeight;
      if (lastScrollHeightRef.current === height) return;
      if (cappedRef.current) {
        scheduleCappedFoldMeasure(cappedJobRef.current!);
        return;
      }
      sync();
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, [innerRef, sync]);

  const capStyle = capped
    ? ({ '--os-fold-lines': String(closedLines) } as CSSProperties)
    : undefined;

  return (
    <div
      ref={hostRef}
      className={`os-reveal${capped ? ' os-reveal--capped' : ''}${
        open ? ' is-open' : ''
      }`}
      style={capStyle}
    >
      <div ref={clipRef} className="os-reveal-clip">
        <div ref={innerRef} className="os-reveal-inner">
          {children}
        </div>
      </div>
    </div>
  );
}
