'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { PageAvatarMode, PageHeroSource } from '@/lib/page-data';

interface PreviewDraft {
  avatarMode: PageAvatarMode;
  heroSource: PageHeroSource;
  baselineAvatarMode: PageAvatarMode;
  baselineHeroSource: PageHeroSource;
}

interface PortfolioFacePreviewContextValue {
  committedAvatarMode: PageAvatarMode;
  committedHeroSource: PageHeroSource;
  previewAvatarMode: PageAvatarMode | null;
  previewHeroSource: PageHeroSource | null;
  effectiveAvatarMode: PageAvatarMode;
  effectiveHeroSource: PageHeroSource;
  isPreviewing: boolean;
  isPreviewingLayout: boolean;
  isPreviewingHeroSource: boolean;
  setPreviewAvatarMode: (mode: PageAvatarMode) => void;
  setPreviewHeroSource: (source: PageHeroSource) => void;
  discardPreview: () => void;
  /** After on-chain save — hold layout until SSR props catch up. */
  commitFacePreview: (next: {
    avatarMode: PageAvatarMode;
    heroSource: PageHeroSource;
  }) => void;
}

const PortfolioFacePreviewContext =
  createContext<PortfolioFacePreviewContextValue | null>(null);

interface PortfolioFacePreviewProviderProps {
  committedAvatarMode: PageAvatarMode;
  committedHeroSource: PageHeroSource;
  initialAvatarMode: PageAvatarMode;
  children: ReactNode;
}

export function PortfolioFacePreviewProvider({
  committedAvatarMode,
  committedHeroSource,
  initialAvatarMode,
  children,
}: PortfolioFacePreviewProviderProps) {
  const [previewDraft, setPreviewDraft] = useState<PreviewDraft | null>(null);
  const [committedOverride, setCommittedOverride] = useState<{
    avatarMode: PageAvatarMode;
    heroSource: PageHeroSource;
  } | null>(null);

  const resolvedCommittedAvatar =
    committedOverride?.avatarMode ?? committedAvatarMode;
  const resolvedCommittedHero =
    committedOverride?.heroSource ?? committedHeroSource;

  useEffect(() => {
    if (
      committedOverride != null &&
      committedAvatarMode === committedOverride.avatarMode &&
      committedHeroSource === committedOverride.heroSource
    ) {
      setCommittedOverride(null);
    }
  }, [committedAvatarMode, committedHeroSource, committedOverride]);

  const activePreview =
    previewDraft?.baselineAvatarMode === resolvedCommittedAvatar &&
    previewDraft?.baselineHeroSource === resolvedCommittedHero
      ? previewDraft
      : null;

  const upsertPreview = useCallback(
    (next: { avatarMode: PageAvatarMode; heroSource: PageHeroSource }) => {
      if (
        next.avatarMode === resolvedCommittedAvatar &&
        next.heroSource === resolvedCommittedHero
      ) {
        setPreviewDraft(null);
        return;
      }

      setPreviewDraft({
        avatarMode: next.avatarMode,
        heroSource: next.heroSource,
        baselineAvatarMode: resolvedCommittedAvatar,
        baselineHeroSource: resolvedCommittedHero,
      });
    },
    [resolvedCommittedAvatar, resolvedCommittedHero]
  );

  const commitFacePreview = useCallback(
    (next: { avatarMode: PageAvatarMode; heroSource: PageHeroSource }) => {
      setCommittedOverride(next);
      setPreviewDraft(null);
    },
    []
  );

  const discardPreview = useCallback(() => {
    setPreviewDraft(null);
  }, []);

  const setPreviewAvatarMode = useCallback(
    (mode: PageAvatarMode) => {
      const heroSource = activePreview?.heroSource ?? resolvedCommittedHero;

      upsertPreview({ avatarMode: mode, heroSource });
    },
    [activePreview, resolvedCommittedHero, upsertPreview]
  );

  const setPreviewHeroSource = useCallback(
    (source: PageHeroSource) => {
      const avatarMode = activePreview?.avatarMode ?? resolvedCommittedAvatar;
      upsertPreview({ avatarMode, heroSource: source });
    },
    [activePreview, resolvedCommittedAvatar, upsertPreview]
  );

  const value = useMemo<PortfolioFacePreviewContextValue>(() => {
    const previewAvatarMode = activePreview?.avatarMode ?? null;
    const previewHeroSource = activePreview?.heroSource ?? null;
    const effectiveAvatarMode =
      previewAvatarMode ??
      committedOverride?.avatarMode ??
      initialAvatarMode;
    const effectiveHeroSource =
      previewHeroSource ?? resolvedCommittedHero;
    const isPreviewingLayout =
      previewAvatarMode !== null &&
      previewAvatarMode !== resolvedCommittedAvatar;
    const isPreviewingHeroSource =
      previewHeroSource !== null &&
      previewHeroSource !== resolvedCommittedHero;
    const isPreviewing = isPreviewingLayout || isPreviewingHeroSource;

    return {
      committedAvatarMode: resolvedCommittedAvatar,
      committedHeroSource: resolvedCommittedHero,
      previewAvatarMode,
      previewHeroSource,
      effectiveAvatarMode,
      effectiveHeroSource,
      isPreviewing,
      isPreviewingLayout,
      isPreviewingHeroSource,
      setPreviewAvatarMode,
      setPreviewHeroSource,
      discardPreview,
      commitFacePreview,
    };
  }, [
    activePreview,
    commitFacePreview,
    committedOverride?.avatarMode,
    discardPreview,
    initialAvatarMode,
    resolvedCommittedAvatar,
    resolvedCommittedHero,
    setPreviewAvatarMode,
    setPreviewHeroSource,
  ]);

  return (
    <PortfolioFacePreviewContext.Provider value={value}>
      {children}
    </PortfolioFacePreviewContext.Provider>
  );
}

export function usePortfolioFacePreview(): PortfolioFacePreviewContextValue {
  const context = useContext(PortfolioFacePreviewContext);
  if (!context) {
    throw new Error(
      'usePortfolioFacePreview must be used within PortfolioFacePreviewProvider'
    );
  }
  return context;
}
