/** Token the holder can flip. Grouped shelf rows open the edition list instead. */
export function heldPostcardFlipToken(opts: {
  mediumKind?: string | null;
  tokenId: string;
  editionCount?: number;
  viewerHolds: boolean;
}): string {
  if (!opts.viewerHolds) return '';
  if ((opts.mediumKind ?? '').trim().toLowerCase() !== 'postcard') return '';
  if ((opts.editionCount ?? 1) > 1) return '';
  return opts.tokenId.trim();
}
