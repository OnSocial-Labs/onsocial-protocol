'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Divider,
  OsHugSheet,
  profileAvatarPriorityForIndex,
  useScrollLock,
} from '@onsocial/ui';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { StandingIdentity } from '@/components/profile/standing-identity';
import { EndorsementListSkeleton } from '@/components/panels/endorsement-list-row';
import { useEndorsementSupporters } from '@/hooks/use-endorsement-supporters';
import { SECONDARY_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { formatEndorsementTime } from '@/lib/endorsement-display';
import { emptyCopyWhenOffline } from '@/lib/empty-copy';
import { invalidateEndorsementSupporters } from '@/lib/endorsement-supporters-client';
import { formatSocialCompact } from '@/lib/format-social-balance';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { portfolioPath } from '@/lib/overlay-routes';
import { SHEET_Z } from '@/lib/sheet-z';

const SUPPORTER_ROW_ESTIMATE_PX = 72;

interface EndorsementSupportersSheetProps {
  open: boolean;
  endorsementId: string | null;
  copy?: string | null;
  zIndex?: number;
  onOpenChange: (open: boolean) => void;
  refreshKey?: number;
}

/**
 * Who put SOCIAL on one vouch — hug list from the focus sheet.
 * Same shape as DAO Votes, not a standing overlay.
 */
export function EndorsementSupportersSheet({
  open,
  endorsementId,
  copy = null,
  zIndex = SHEET_Z.nested,
  onOpenChange,
  refreshKey = 0,
}: EndorsementSupportersSheetProps) {
  const [closing, setClosing] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const sheetOpen = open && !closing && Boolean(endorsementId);
  useScrollLock(open || closing);
  const { supporters, error } = useEndorsementSupporters(endorsementId, {
    enabled: open && Boolean(endorsementId),
    refreshKey: refreshKey + retryKey,
  });

  const requestClose = useCallback(() => {
    setClosing(true);
  }, []);

  const handleClosed = useCallback(() => {
    setClosing(false);
    onOpenChange(false);
  }, [onOpenChange]);

  const retry = useCallback(() => {
    if (endorsementId) invalidateEndorsementSupporters(endorsementId);
    setRetryKey((key) => key + 1);
  }, [endorsementId]);

  const errorMessage = error ? emptyCopyWhenOffline(error) : error;

  const listRef = useRef<HTMLDivElement>(null);
  const rows = supporters ?? [];
  const keys = useMemo(() => rows.map((row) => row.accountId), [rows]);
  const { windowed, start, end, topSpacer, bottomSpacer, registerRow } =
    useFeedWindow({
      keys,
      hostRef: listRef,
      anchorQuery: SECONDARY_ANCHOR_QUERY,
      estimate: SUPPORTER_ROW_ESTIMATE_PX,
    });

  return (
    <OsHugSheet
      open={sheetOpen}
      onClose={requestClose}
      onClosed={handleClosed}
      label="Supporters"
      {...(copy ? { copy } : {})}
      closeAriaLabel="Close supporters"
      backdropLabel="Close supporters"
      zIndex={zIndex}
      initialDetent="peek"
      peekRatio={0.55}
      panelClassName="os-sheet-cap-standard"
      bodyClassName="endorsement-supporters-sheet-body"
    >
      {supporters == null ? (
        <EndorsementListSkeleton rows={3} withAside />
      ) : (
        <OsPageBodyAppear>
          {errorMessage ? (
            <div className="endorsement-supporters-empty-block">
              <p className="endorsement-supporters-empty">{errorMessage}</p>
              <div className="standing-panel-empty-actions">
                <OsEmptyAction onClick={retry}>Retry</OsEmptyAction>
              </div>
            </div>
          ) : supporters.length === 0 ? (
            <p className="endorsement-supporters-empty">No supporters yet.</p>
          ) : (
            <div
              ref={listRef}
              className="standing-list endorsement-supporters-list"
            >
              {windowed && topSpacer > 0 ? (
                <div
                  style={{ height: topSpacer }}
                  aria-hidden="true"
                  data-feed-window-spacer="top"
                />
              ) : null}
              {rows.slice(start, end).map((row, index) => {
                const time = formatEndorsementTime({
                  blockTimestamp: row.latestSupportAt ?? 0,
                  since: 0,
                });
                const amount = formatSocialCompact(row.totalAmountYocto);
                return (
                  <div
                    key={row.accountId}
                    ref={registerRow(row.accountId)}
                    data-secondary-key={row.accountId}
                  >
                    {start + index > 0 ? <Divider variant="item" /> : null}
                    <div className="standing-row endorsement-supporter-row">
                      <Link
                        href={portfolioPath(row.accountId)}
                        className="standing-row-main"
                        scroll={false}
                      >
                        <StandingIdentity
                          accountId={row.accountId}
                          profileName={row.name}
                          avatarUrl={row.avatarUrl}
                          priority={profileAvatarPriorityForIndex(
                            start + index
                          )}
                        />
                      </Link>
                      <div className="standing-row-aside">
                        {time ? (
                          <span className="standing-row-time">{time}</span>
                        ) : null}
                        <span className="endorsement-supporters-amount">
                          {amount} SOCIAL
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
              {windowed && bottomSpacer > 0 ? (
                <div
                  style={{ height: bottomSpacer }}
                  aria-hidden="true"
                  data-feed-window-spacer="bottom"
                />
              ) : null}
            </div>
          )}
        </OsPageBodyAppear>
      )}
    </OsHugSheet>
  );
}
