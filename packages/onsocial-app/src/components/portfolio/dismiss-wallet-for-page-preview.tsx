'use client';

import { useEffect } from 'react';
import { useAppAccountSheet } from '@/contexts/app-account-sheet-context';
import { usePortfolioFacePreview } from '@/contexts/portfolio-face-preview-context';
import { usePortfolioMoodPreview } from '@/contexts/portfolio-mood-preview-context';

/** Page look / mood preview paints on the portfolio — drop the wallet sheet. */
export function DismissWalletForPagePreview() {
  const { isPreviewing: isPreviewingFace } = usePortfolioFacePreview();
  const { isPreviewingMood } = usePortfolioMoodPreview();
  const { open: walletOpen, closeAccountSheet } = useAppAccountSheet();
  const previewing = isPreviewingFace || isPreviewingMood;

  useEffect(() => {
    if (previewing && walletOpen) {
      closeAccountSheet();
    }
  }, [previewing, walletOpen, closeAccountSheet]);

  return null;
}