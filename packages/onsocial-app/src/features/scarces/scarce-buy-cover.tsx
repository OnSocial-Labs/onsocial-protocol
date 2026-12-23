'use client';

import { useState } from 'react';
import { DropArtOverlay } from '@/features/scarces/drop-artwork-preview';

/**
 * Commerce cover thumb — tap opens the same zoom overlay as list / Drop art.
 * Postcards keep their 3:2 card.
 */
export function ScarceBuyCover({
  src,
  label,
  postcard = false,
}: {
  src: string;
  label: string;
  postcard?: boolean;
}) {
  const [zoomOpen, setZoomOpen] = useState(false);
  const trimmed = src.trim();
  if (!trimmed) return null;

  return (
    <>
      <button
        type="button"
        className={`scarce-buy-media scarce-buy-media--zoom${
          postcard ? ' is-postcard' : ''
        }`}
        aria-label={`Preview ${label}`}
        aria-haspopup="dialog"
        aria-expanded={zoomOpen}
        onClick={() => setZoomOpen(true)}
      >
        <img src={trimmed} alt="" />
      </button>
      <DropArtOverlay
        open={zoomOpen}
        src={trimmed}
        label={`Preview ${label}`}
        onClose={() => setZoomOpen(false)}
      />
    </>
  );
}
