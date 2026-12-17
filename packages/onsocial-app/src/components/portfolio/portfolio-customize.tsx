'use client';

import { Divider, GlassSheet, pushSheet, SheetHeader } from '@onsocial/ui';
import {
  useRef,
  useState,
  useCallback,
  useEffect,
  type CSSProperties,
} from 'react';
import {
  effectiveMoodTintHue,
  isPageMoodUnlocked,
  PAGE_MOOD_CATALOG,
  resolvePageMoodId,
} from '@onsocial/sdk';
import { MoodSheet } from '@/components/moods/mood-sheet';
import {
  CUSTOMIZE_CONNECT_CTA,
  CUSTOMIZE_CONNECT_HINT,
} from '@/components/portfolio/customize-connect-voice';
import { accountIdsEqual } from '@/lib/account-match';
import { moodSheetRowInlineStyle } from '@/lib/moods/resolve';
import type { ResolvedMood } from '@/lib/moods/types';
import { PREMIUM_MOOD_PRESETS as APP_PREMIUM_MOOD_PRESETS } from '@/lib/moods/presets';
import type {
  PageAvatarMode,
  PageHeroSource,
  PublicPageConfig,
} from '@/lib/page-data';
import { SHEET_Z } from '@/lib/sheet-z';
import { usePortfolioFacePreview } from '@/contexts/portfolio-face-preview-context';
import { useApplyPageFace } from '@/hooks/use-apply-page-face';
import { PortfolioCustomizeBook } from '@/components/portfolio/portfolio-customize-book';
import { PortfolioCustomizeSong } from '@/components/portfolio/portfolio-customize-song';
import {
  readPinnedBookId,
  readPinnedSongId,
  readPinnedSongStart,
} from '@/lib/page-face';
import { useDaoPageCapability } from '@/hooks/use-dao-page-capability';
import { usePortfolioMoodVars } from '@/hooks/use-portfolio-mood-vars';
import { usePortfolioCustomize } from '@/contexts/portfolio-customize-context';
import { usePortfolioDockRevealAfterSheetClosed } from '@/hooks/use-portfolio-dock-reveal-after-sheet';
import { usePortfolioMoodPreview } from '@/contexts/portfolio-mood-preview-context';

interface PortfolioCustomizeProps {
  pageAccountId: string;
  config: PublicPageConfig;
  mood: ResolvedMood;
  isDao?: boolean;
}

const AVATAR_OPTIONS: Array<{
  id: PageAvatarMode;
  label: string;
}> = [
  { id: 'standard', label: 'Card' },
  { id: 'cover', label: 'Cover' },
];

const HERO_SOURCE_OPTIONS: Array<{
  id: PageHeroSource;
  label: string;
}> = [
  { id: 'banner', label: 'Banner' },
  { id: 'avatar', label: 'Avatar' },
  { id: 'none', label: 'Minimal' },
];

export function PortfolioCustomize({
  pageAccountId,
  config,
  mood,
  isDao = false,
}: PortfolioCustomizeProps) {
  const [open, setOpen] = useState(false);
  const [moodOpen, setMoodOpen] = useState(false);
  const {
    effectiveAvatarMode,
    effectiveHeroSource,
    isPreviewing: isPreviewingFace,
    isPreviewingHeroSource,
    isPreviewingLayout,
    setPreviewAvatarMode,
    setPreviewHeroSource,
  } = usePortfolioFacePreview();
  const {
    connect,
    error: faceError,
    isApplying: isApplyingFace,
    isOwner: isAccountOwner,
    needsConnect,
    walletAccountId,
    applyPinnedBook,
    applyPinnedSong,
  } = useApplyPageFace(pageAccountId, config);
  const { canPropose, eligibility } = useDaoPageCapability(
    pageAccountId,
    isDao
  );
  // DAO mood is a Call — gate like Manage → Propose mood / Boost.
  const canEditMood =
    isAccountOwner ||
    (isDao ? Boolean(eligibility?.canProposeCall) : canPropose);
  const canCustomizeFace = isAccountOwner;

  const isApplying = isApplyingFace;
  const error = faceError;
  const isCoverLayout = effectiveAvatarMode === 'cover';
  const controlsLocked =
    needsConnect ||
    Boolean(
      walletAccountId && !accountIdsEqual(walletAccountId, pageAccountId)
    );
  const controlsDisabled = isApplying || controlsLocked;
  const {
    effectiveMood,
    isPreviewingMood,
    registerMoodSheetOpen,
    unregisterMoodSheetOpen,
    setPreviewTint,
    committedTint,
  } = usePortfolioMoodPreview();
  const signaturePreset = APP_PREMIUM_MOOD_PRESETS.signature;
  const signatureUnlocked = isPageMoodUnlocked(
    { moodUnlocks: config.moodUnlocks },
    'signature',
    PAGE_MOOD_CATALOG
  );
  const storedSignatureHue = effectiveMoodTintHue(
    'signature',
    config.theme,
    signaturePreset.theme.accent
  );
  const savedSignatureHue =
    committedTint?.moodId === 'signature'
      ? committedTint.hue
      : storedSignatureHue;
  const [draftSignatureHue, setDraftSignatureHue] = useState(savedSignatureHue);
  const draftSignatureHueRef = useRef(savedSignatureHue);
  const customizeApi = usePortfolioCustomize();
  const customizeOpenRef = useRef(false);
  customizeOpenRef.current = open;
  const revealDockAfterSheet = usePortfolioDockRevealAfterSheetClosed();

  // Face mood comes from preview state — skip live DOM observer while Customize opens.
  const { moodId: portfolioMoodId, style: portfolioMoodStyle } =
    usePortfolioMoodVars(pageAccountId, walletAccountId ?? '', false);
  const moodAccent =
    effectiveMood.cssVars['--mood-accent-chrome'] ??
    effectiveMood.cssVars['--mood-preset-accent'] ??
    effectiveMood.cssVars['--mood-accent'];
  const customizePanelStyle = {
    ...effectiveMood.cssVars,
    ...portfolioMoodStyle,
    ...(moodAccent
      ? {
          '--glass-sheet-accent': moodAccent,
          '--mood-accent': moodAccent,
          '--mood-accent-chrome': moodAccent,
        }
      : {}),
  } as CSSProperties;
  const customizeMoodRowStyle = moodSheetRowInlineStyle(
    {},
    effectiveMood.cssVars['--mood-preset-accent'] ??
      effectiveMood.cssVars['--mood-accent'],
    effectiveMood.cssVars['--mood-preset-accent-light'] ??
      effectiveMood.cssVars['--mood-accent-light']
  ) as CSSProperties;

  const openCustomizeSheet = useCallback(() => {
    setDraftSignatureHue(savedSignatureHue);
    draftSignatureHueRef.current = savedSignatureHue;
    setOpen(true);
  }, [savedSignatureHue]);

  const openMoodSheet = useCallback(() => {
    if (open) {
      pushSheet();
    }
    setMoodOpen(true);
  }, [open]);

  useEffect(() => {
    if (!customizeApi || !canCustomizeFace) {
      return;
    }

    customizeApi.registerOpen(openCustomizeSheet);
    return () => customizeApi.unregisterOpen();
  }, [customizeApi, canCustomizeFace, openCustomizeSheet]);

  useEffect(() => {
    // DAO faces register before council eligibility resolves so Manage →
    // Propose mood is not a silent no-op while capability is still loading.
    if (!isDao && !canEditMood) {
      return;
    }

    registerMoodSheetOpen(openMoodSheet);
    return () => unregisterMoodSheetOpen();
  }, [
    canEditMood,
    isDao,
    openMoodSheet,
    registerMoodSheetOpen,
    unregisterMoodSheetOpen,
  ]);

  useEffect(() => {
    if (!isPreviewingMood && !isPreviewingFace) {
      return;
    }
    setOpen(false);
    setMoodOpen(false);
  }, [isPreviewingFace, isPreviewingMood]);

  if (!canEditMood) {
    return null;
  }

  if (!canCustomizeFace) {
    return (
      <MoodSheet
        open={moodOpen}
        pageAccountId={pageAccountId}
        pageConfig={config}
        activeMood={mood}
        isDao={isDao}
        onClose={() => setMoodOpen(false)}
        onSheetClosed={revealDockAfterSheet}
      />
    );
  }

  function handlePreview(avatarMode: PageAvatarMode) {
    if (avatarMode === effectiveAvatarMode) {
      setOpen(false);
      return;
    }

    setPreviewAvatarMode(avatarMode);
    setOpen(false);
  }

  function handleHeroSourcePreview(next: PageHeroSource) {
    if (next === effectiveHeroSource && !isPreviewingHeroSource) {
      setOpen(false);
      return;
    }

    setPreviewHeroSource(next);
    setOpen(false);
  }

  function handleSignatureHueInput(nextHue: number) {
    const normalized = ((nextHue % 360) + 360) % 360;
    draftSignatureHueRef.current = normalized;
    setDraftSignatureHue(normalized);
  }

  function beginSignatureHuePreview() {
    const nextHue = draftSignatureHueRef.current;
    if (Math.round(nextHue) === Math.round(savedSignatureHue)) {
      return;
    }

    setPreviewTint('signature', nextHue);
    setOpen(false);
  }

  const showSignatureHue =
    effectiveMood.id === 'signature' &&
    signatureUnlocked &&
    isAccountOwner &&
    !needsConnect;
  const moodPageId =
    resolvePageMoodId(String(effectiveMood.id)) ?? 'protocol';

  return (
    <>
      <GlassSheet
        open={open}
        onClose={() => setOpen(false)}
        onClosed={revealDockAfterSheet}
        tone="mood-thread"
        sizing="hug"
        moodId={portfolioMoodId ?? effectiveMood.id}
        panelStyle={customizePanelStyle}
        initialDetent="full"
        zIndex={SHEET_Z.facts}
        ariaLabelledBy="customize-sheet-title"
        backdropLabel="Close customize"
        panelClassName="customize-sheet-panel os-sheet-cap-standard"
        bodyClassName="customize-sheet-body os-hug-sheet-body"
        header={
          <SheetHeader
            titleId="customize-sheet-title"
            title="Customize"
            onClose={() => setOpen(false)}
            closeAriaLabel="Close customize"
          />
        }
      >
        {needsConnect ? (
          <div className="customize-sheet-actions">
            <p className="customize-sheet-copy">{CUSTOMIZE_CONNECT_HINT}</p>
            <button
              type="button"
              className="customize-sheet-primary"
              onClick={connect}
            >
              {CUSTOMIZE_CONNECT_CTA}
            </button>
          </div>
        ) : null}

        {!needsConnect &&
        walletAccountId &&
        !accountIdsEqual(walletAccountId, pageAccountId) ? (
          <div className="customize-sheet-actions">
            <p className="customize-sheet-copy">
              Connected as @{walletAccountId}. Switch to @{pageAccountId} to
              customize this page.
            </p>
          </div>
        ) : null}

        {error ? <p className="customize-sheet-error">{error}</p> : null}

        <div className="customize-sheet-section">
          <p className="customize-sheet-label">Mood</p>
          <div className="os-surface-row-list">
            <button
              type="button"
              data-mood={moodPageId}
              className={`mood-sheet-item customize-mood-option is-active is-selectable${
                isPreviewingMood ? ' is-previewing' : ''
              }`}
              style={customizeMoodRowStyle}
              disabled={controlsDisabled}
              onClick={openMoodSheet}
            >
              <span className="os-surface-row-badge">
                {isPreviewingMood ? 'Previewing' : 'Change'}
              </span>
              <span className="customize-mood-option-copy">
                <span className="mood-sheet-item-label">
                  {effectiveMood.label}
                </span>
                <span className="mood-sheet-item-tagline">
                  {effectiveMood.tagline}
                </span>
              </span>
            </button>
          </div>
        </div>

        {showSignatureHue ? (
          <>
            <Divider variant="section" className="customize-sheet-divider" />
            <div className="customize-sheet-section">
              <p className="customize-sheet-label" id="customize-ink-hue-label">
                Ink hue
              </p>
              <p className="customize-sheet-copy customize-sheet-copy--inline">
                Release to preview on your page. Save when it looks right.
              </p>
              <label className="customize-hue-control">
                <span className="customize-hue-preview" aria-hidden>
                  <span
                    className="customize-hue-preview-fill"
                    style={{
                      background: `hsl(${draftSignatureHue} 72% 58%)`,
                    }}
                  />
                </span>
                <input
                  type="range"
                  className="customize-hue-slider"
                  min={0}
                  max={359}
                  step={1}
                  value={draftSignatureHue}
                  disabled={controlsDisabled}
                  aria-labelledby="customize-ink-hue-label"
                  aria-valuetext={`${Math.round(draftSignatureHue)} degrees`}
                  onChange={(event) =>
                    handleSignatureHueInput(Number(event.target.value))
                  }
                  onPointerUp={beginSignatureHuePreview}
                  onKeyUp={(event) => {
                    if (event.key === 'Enter') {
                      beginSignatureHuePreview();
                    }
                  }}
                />
                <span className="customize-hue-value">
                  {Math.round(draftSignatureHue)}°
                </span>
              </label>
            </div>
          </>
        ) : null}

        <Divider variant="section" className="customize-sheet-divider" />
        <div className="customize-sheet-section">
          <p className="customize-sheet-label">Layout</p>
          <p className="customize-sheet-copy customize-sheet-copy--inline">
            Preview on your page. Save from the bar when it looks right.
          </p>
          <div
            className="os-segmented-control"
            role="group"
            aria-label="Layout"
          >
            {AVATAR_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`os-segmented-option os-disabled-ink${
                  option.id === effectiveAvatarMode ? ' is-active' : ''
                }`}
                disabled={controlsDisabled}
                aria-pressed={option.id === effectiveAvatarMode}
                onClick={() => handlePreview(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <Divider variant="section" className="customize-sheet-divider" />
        <div className="customize-sheet-section">
          <p className="customize-sheet-label">Hero</p>
          {isCoverLayout ? (
            <>
              <p className="customize-sheet-copy customize-sheet-copy--inline">
                Cover uses your avatar.
              </p>
              {isPreviewingLayout && isPreviewingHeroSource ? (
                <p className="customize-sheet-copy customize-sheet-copy--inline">
                  Switch to Card to preview Banner, Avatar, or Minimal.
                </p>
              ) : null}
            </>
          ) : (
            <div
              className="os-segmented-control"
              role="group"
              aria-label="Hero source"
            >
              {HERO_SOURCE_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={`os-segmented-option os-disabled-ink${
                    option.id === effectiveHeroSource ? ' is-active' : ''
                  }`}
                  disabled={controlsDisabled}
                  aria-pressed={option.id === effectiveHeroSource}
                  onClick={() => handleHeroSourcePreview(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {canCustomizeFace ? (
          <PortfolioCustomizeSong
            key={pageAccountId}
            accountId={pageAccountId}
            songId={readPinnedSongId(config)}
            songStart={readPinnedSongStart(config)}
            disabled={controlsDisabled}
            note={faceError}
            onSave={(next, start) => applyPinnedSong(next, start)}
          />
        ) : null}

        {canCustomizeFace ? (
          <PortfolioCustomizeBook
            key={`${pageAccountId}-book`}
            accountId={pageAccountId}
            bookId={readPinnedBookId(config)}
            disabled={controlsDisabled}
            note={faceError}
            onSave={(next) => applyPinnedBook(next)}
          />
        ) : null}
      </GlassSheet>

      <MoodSheet
        open={moodOpen}
        pageAccountId={pageAccountId}
        pageConfig={config}
        activeMood={mood}
        isDao={isDao}
        onClose={() => setMoodOpen(false)}
        onSheetClosed={() => {
          if (!customizeOpenRef.current) {
            revealDockAfterSheet();
          }
        }}
        zIndex={moodOpen && open ? SHEET_Z.nested : SHEET_Z.list}
        presentation={open ? 'appear' : 'enter'}
      />
    </>
  );
}
