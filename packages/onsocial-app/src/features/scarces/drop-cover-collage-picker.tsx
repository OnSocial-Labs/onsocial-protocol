'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { THEME_MANIFEST, type Palette } from '@onsocial/text-card';
import { ChevronLeftIcon, ChevronRightIcon } from '@onsocial/ui';
import { DropArtOverlay } from '@/features/scarces/drop-artwork-preview';
import { ScarceChoiceField } from '@/features/scarces/scarce-choice-field';
import {
  ScarceFinishSwatch,
  ScarceFormatSwatch,
} from '@/features/scarces/scarce-choice-visuals';
import { SHEET_Z } from '@/lib/sheet-z';
import {
  COLLAGE_FONT_DESCRIPTIONS,
  COLLAGE_FONT_LABELS,
  COLLAGE_FONTS,
  COLLAGE_STYLE_LABELS,
  COLLAGE_STYLES,
  DEFAULT_COLLAGE_FONT,
  isCollagePaperDark,
  nextCollageStyle,
  STYLE_PAPER,
  type CollageFont,
  type CollageSeatImage,
  type CollageStyle,
  renderVariationCoverCollage,
} from '@/lib/variation-cover-collage';

/** Explicit Finish only — same papers as mint-from-post (no Auto). */
export type CollagePaper = Palette;

/** Default packaging Finish — warm light paper, stable across style flips. */
export const DEFAULT_COLLAGE_PAPER: CollagePaper = 'light';

export type DropCoverCollageSelection = {
  style: CollageStyle;
  showTitle: boolean;
  showLabel: boolean;
  paper: CollagePaper;
  /** Packaging title voice — same Format fonts as mint-from-post. */
  font: CollageFont;
  blob: Blob | null;
  previewUrl: string | null;
};

/** Typing a printed title redraws the canvas after a pause, not per key. */
const TITLE_REDRAW_DELAY_MS = 250;

type ChromeDraft = {
  style: CollageStyle;
  showTitle: boolean;
  showLabel: boolean;
  paper: CollagePaper;
  font: CollageFont;
};

type DropCoverCollagePickerProps = {
  images: CollageSeatImage[];
  coverSeat: number;
  uniqueCount: number;
  /** Drop title burned into the packaging cover when showTitle is on. */
  title?: string;
  disabled?: boolean;
  value: DropCoverCollageSelection;
  onChange: (next: DropCoverCollageSelection) => void;
};

function CollageFontSwatch({
  font,
  size = 'option',
}: {
  font: CollageFont;
  size?: 'option' | 'chip';
}) {
  if (font === 'header') {
    return (
      <span
        className={`os-choice-swatch os-choice-swatch--format os-choice-swatch--format-header os-choice-swatch--${size}`}
        aria-hidden
      >
        <span className="os-choice-format-aa">Aa</span>
      </span>
    );
  }
  return <ScarceFormatSwatch format={font} size={size} />;
}

function StyleSwatch({
  style,
  size = 'option',
  paperHex,
}: {
  style: CollageStyle;
  size?: 'option' | 'chip';
  /** Live paper so drawer examples match the cover (esp. Mosaic / Film). */
  paperHex?: string;
}) {
  const paper = paperHex?.trim() || STYLE_PAPER[style];
  const dark = isCollagePaperDark(paper);
  return (
    <span
      className={`drop-collage-style-swatch drop-collage-style-swatch--${style} drop-collage-style-swatch--${size}${
        dark ? ' is-dark' : ''
      }`}
      style={{ ['--drop-collage-swatch-paper' as string]: paper }}
      aria-hidden
    />
  );
}

function paperHexFor(paper: CollagePaper): string {
  const finish = THEME_MANIFEST.palettes.find((item) => item.key === paper);
  if (finish?.bgFrom) return finish.bgFrom;
  if (paper !== DEFAULT_COLLAGE_PAPER) {
    const fallback = THEME_MANIFEST.palettes.find(
      (item) => item.key === DEFAULT_COLLAGE_PAPER
    );
    if (fallback?.bgFrom) return fallback.bgFrom;
  }
  return '#FAFAF6';
}

function inkHexFor(paper: CollagePaper): string {
  const finish = THEME_MANIFEST.palettes.find((item) => item.key === paper);
  if (finish?.textPrimary) return finish.textPrimary;
  const fallback = THEME_MANIFEST.palettes.find(
    (item) => item.key === DEFAULT_COLLAGE_PAPER
  );
  return fallback?.textPrimary ?? '#0B0B0F';
}

/**
 * Variation Drop packaging cover — thumb and arrows on the form.
 * Tap the cover to style it.
 */
export function DropCoverCollagePicker({
  images,
  coverSeat,
  uniqueCount,
  title = '',
  disabled = false,
  value,
  onChange,
}: DropCoverCollagePickerProps) {
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoomOpen, setZoomOpen] = useState(false);
  const committedPreviewRef = useRef<string | null>(null);

  const revokeCommitted = useCallback(() => {
    if (committedPreviewRef.current) {
      URL.revokeObjectURL(committedPreviewRef.current);
      committedPreviewRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      revokeCommitted();
    },
    [revokeCommitted]
  );

  const renderGenRef = useRef(0);
  const renderCommitted = useCallback(
    async (chrome: ChromeDraft) => {
      if (images.length === 0) {
        revokeCommitted();
        onChange({
          ...chrome,
          blob: null,
          previewUrl: null,
        });
        return;
      }
      onChange({
        ...chrome,
        blob: value.blob,
        previewUrl: value.previewUrl,
      });
      const gen = ++renderGenRef.current;
      setRendering(true);
      setError(null);
      try {
        const blob = await renderVariationCoverCollage({
          images,
          coverSeat,
          uniqueCount,
          style: chrome.style,
          title,
          showTitle: chrome.showTitle,
          showLabel: chrome.showLabel,
          paperColor: paperHexFor(chrome.paper),
          inkColor: inkHexFor(chrome.paper),
          font: chrome.font,
        });
        if (gen !== renderGenRef.current) return;
        revokeCommitted();
        const previewUrl = URL.createObjectURL(blob);
        committedPreviewRef.current = previewUrl;
        onChange({ ...chrome, blob, previewUrl });
      } catch (cause) {
        if (gen !== renderGenRef.current) return;
        setError(
          cause instanceof Error
            ? cause.message
            : 'Could not build the cover collage.'
        );
      } finally {
        if (gen === renderGenRef.current) setRendering(false);
      }
    },
    [
      coverSeat,
      images,
      onChange,
      revokeCommitted,
      title,
      uniqueCount,
      value.blob,
      value.previewUrl,
    ]
  );

  const imageKey = images.map((img) => `${img.seat}:${img.src}`).join('|');
  const printedTitle = value.showTitle ? title : '';
  const lastDrawRef = useRef<{
    seats: string;
    title: string;
    showTitle: boolean;
  } | null>(null);
  useEffect(() => {
    const seats = `${imageKey}#${coverSeat}#${uniqueCount}`;
    const last = lastDrawRef.current;
    lastDrawRef.current = {
      seats,
      title: printedTitle,
      showTitle: value.showTitle,
    };
    const sameSeats = last != null && last.seats === seats;
    // The title chip already redrew.
    if (sameSeats && last.showTitle !== value.showTitle) return;
    const titleOnly = sameSeats && last.title !== printedTitle;
    const draw = () =>
      void renderCommitted({
        style: value.style,
        showTitle: value.showTitle,
        showLabel: value.showLabel,
        paper: value.paper,
        font: value.font,
      });
    if (!titleOnly) {
      draw();
      return;
    }
    const timer = window.setTimeout(draw, TITLE_REDRAW_DELAY_MS);
    return () => window.clearTimeout(timer);
    // Seats / cover / printed title only — chips/arrows call renderCommitted directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional
  }, [imageKey, coverSeat, uniqueCount, printedTitle]);

  const cycle = useCallback(
    (delta: 1 | -1) => {
      if (disabled) return;
      void renderCommitted({
        style: nextCollageStyle(value.style, delta),
        showTitle: value.showTitle,
        showLabel: value.showLabel,
        paper: value.paper,
        font: value.font,
      });
    },
    [
      disabled,
      renderCommitted,
      value.font,
      value.paper,
      value.showLabel,
      value.showTitle,
      value.style,
    ]
  );

  const paperOptions = useMemo(
    () =>
      THEME_MANIFEST.palettes.map((item) => ({
        value: item.key as Palette,
        label: item.label,
        description: item.tagline,
        leading: (
          <ScarceFinishSwatch
            bgFrom={item.bgFrom}
            bgTo={item.bgTo}
            textPrimary={item.textPrimary}
          />
        ),
      })),
    []
  );

  if (images.length === 0) return null;

  const activePaper = THEME_MANIFEST.palettes.find(
    (item) => item.key === value.paper
  );
  const chipPaperHex = paperHexFor(value.paper);
  const styleOptions = COLLAGE_STYLES.map((style) => ({
    value: style,
    label: COLLAGE_STYLE_LABELS[style],
    // Preview every layout on the chosen Finish — style flips don't change paper.
    leading: <StyleSwatch style={style} paperHex={chipPaperHex} />,
  }));
  const fontOptions = COLLAGE_FONTS.map((font) => ({
    value: font,
    label: COLLAGE_FONT_LABELS[font],
    description: COLLAGE_FONT_DESCRIPTIONS[font],
    leading: <CollageFontSwatch font={font} />,
  }));
  const titleDisabled = disabled || rendering || !title.trim();
  const chromeDisabled = disabled || rendering;

  return (
    <div className="guild-field drop-collage-field">
      <span>Drop cover</span>
      <div className="drop-collage-picker-row">
        <button
          type="button"
          className="drop-collage-arrow os-disabled-ink"
          aria-label="Previous cover style"
          disabled={disabled || rendering}
          onClick={() => cycle(-1)}
        >
          <ChevronLeftIcon className="drop-cal-nav-icon" aria-hidden />
        </button>
        {/* Art-card packaging face — larger than the set strip seats. */}
        <div className="drop-cover-seat-grid drop-collage-thumb-grid">
          <div className="drop-cover-seat-shell">
            <button
              type="button"
              className="drop-cover-seat drop-cover-seat--zoom"
              disabled={disabled || !value.previewUrl}
              aria-label="Open drop cover"
              aria-haspopup="dialog"
              aria-expanded={zoomOpen}
              onClick={() => {
                if (value.previewUrl) setZoomOpen(true);
              }}
            >
              {value.previewUrl ? (
                <img src={value.previewUrl} alt="" />
              ) : (
                <span className="drop-collage-thumb-empty">
                  {rendering ? '…' : 'Cover'}
                </span>
              )}
            </button>
          </div>
        </div>
        <button
          type="button"
          className="drop-collage-arrow os-disabled-ink"
          aria-label="Next cover style"
          disabled={disabled || rendering}
          onClick={() => cycle(1)}
        >
          <ChevronRightIcon className="drop-cal-nav-icon" aria-hidden />
        </button>
      </div>

      {error ? (
        <p className="profile-support-error" role="alert">
          {error}
        </p>
      ) : null}

      {value.previewUrl ? (
        <DropArtOverlay
          open={zoomOpen}
          src={value.previewUrl}
          label="Drop cover"
          onClose={() => setZoomOpen(false)}
          onPrev={() => cycle(-1)}
          onNext={() => cycle(1)}
          footer={
            <div className="drop-collage-overlay-controls">
              <div className="drop-collage-overlay-controls-row">
                <ScarceChoiceField
                  label="Style"
                  value={value.style}
                  options={styleOptions}
                  disabled={disabled || rendering}
                  copy="Packaging collage layout."
                  chipLeading={
                    <StyleSwatch
                      style={value.style}
                      size="chip"
                      paperHex={chipPaperHex}
                    />
                  }
                  zIndex={SHEET_Z.overlayNested}
                  onChange={(style) =>
                    void renderCommitted({
                      style,
                      showTitle: value.showTitle,
                      showLabel: value.showLabel,
                      paper: value.paper,
                      font: value.font,
                    })
                  }
                />
                <ScarceChoiceField
                  label="Paper"
                  value={value.paper}
                  options={paperOptions}
                  disabled={disabled || rendering}
                  copy="Background finish."
                  chipLeading={
                    <ScarceFinishSwatch
                      bgFrom={chipPaperHex}
                      bgTo={activePaper?.bgTo ?? chipPaperHex}
                      textPrimary={inkHexFor(value.paper)}
                      size="chip"
                    />
                  }
                  zIndex={SHEET_Z.overlayNested}
                  onChange={(paper) =>
                    void renderCommitted({
                      style: value.style,
                      showTitle: value.showTitle,
                      showLabel: value.showLabel,
                      paper,
                      font: value.font,
                    })
                  }
                />
                <ScarceChoiceField
                  label="Font"
                  value={value.font}
                  options={fontOptions}
                  disabled={disabled || rendering}
                  copy="Title typeface."
                  chipLeading={
                    <CollageFontSwatch font={value.font} size="chip" />
                  }
                  zIndex={SHEET_Z.overlayNested}
                  onChange={(font) =>
                    void renderCommitted({
                      style: value.style,
                      showTitle: value.showTitle,
                      showLabel: value.showLabel,
                      paper: value.paper,
                      font,
                    })
                  }
                />
              </div>
              <div className="drop-collage-overlay-controls-row">
                <button
                  type="button"
                  className={`os-surface-chip os-choice-chip${
                    value.showTitle ? ' is-selected' : ''
                  }`}
                  disabled={titleDisabled}
                  aria-pressed={value.showTitle}
                  aria-label={`Title: ${value.showTitle ? 'On' : 'Off'}`}
                  onClick={() => {
                    if (titleDisabled) return;
                    void renderCommitted({
                      style: value.style,
                      showTitle: !value.showTitle,
                      showLabel: value.showLabel,
                      paper: value.paper,
                      font: value.font,
                    });
                  }}
                >
                  <span className="os-choice-chip-label">Title</span>
                  <span className="os-choice-chip-value">
                    {value.showTitle ? 'On' : 'Off'}
                  </span>
                </button>
                <button
                  type="button"
                  className={`os-surface-chip os-choice-chip${
                    value.showLabel ? ' is-selected' : ''
                  }`}
                  disabled={chromeDisabled}
                  aria-pressed={value.showLabel}
                  aria-label={`Label: ${value.showLabel ? 'On' : 'Off'}`}
                  onClick={() => {
                    if (chromeDisabled) return;
                    void renderCommitted({
                      style: value.style,
                      showTitle: value.showTitle,
                      showLabel: !value.showLabel,
                      paper: value.paper,
                      font: value.font,
                    });
                  }}
                >
                  <span className="os-choice-chip-label">Label</span>
                  <span className="os-choice-chip-value">
                    {value.showLabel ? 'On' : 'Off'}
                  </span>
                </button>
              </div>
            </div>
          }
        />
      ) : null}
    </div>
  );
}

export function emptyCollageSelection(
  style: CollageStyle = 'pack',
  showLabel = false,
  showTitle = true,
  paper: CollagePaper = DEFAULT_COLLAGE_PAPER,
  font: CollageFont = DEFAULT_COLLAGE_FONT
): DropCoverCollageSelection {
  return {
    style,
    showTitle,
    showLabel,
    paper,
    font,
    blob: null,
    previewUrl: null,
  };
}
