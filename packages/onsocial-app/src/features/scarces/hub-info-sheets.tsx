'use client';

import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import {
  Divider,
  OsHugSheet,
  OsIconAction,
  ProtocolMotionArrow,
  ShieldCheckIcon,
  UserPlusFillIcon,
  UserPlusIcon,
  useScrollLock,
} from '@onsocial/ui';
import {
  SheetFactCopy,
  SheetFactCount,
  SheetFactRow,
  SheetFactSection,
} from '@onsocial/ui';
import {
  ActionDrawer,
  type ActionDrawerItem,
} from '@/components/ui/action-drawer';
import {
  appVolumeNearLabel,
  creatorAccessLabel,
  creatorAccessShort,
  hubUsesCreatorRoster,
  type AppStatsView,
  type AppView,
} from '@/features/scarces/apps-data';
import { collectionCreatorNameLine } from '@/features/scarces/collection-creator-face';
import {
  HubAddRosterSheet,
  type HubAddRosterKind,
} from '@/features/scarces/hub-add-roster-sheet';
import { hubCategoryLabel } from '@/features/scarces/hub-categories';
import type { HubDaoOwnerPropose } from '@/features/scarces/hub-dao-owner';
import { HubRosterList } from '@/features/scarces/hub-roster-list';
import {
  hubRosterIsOwnerOnly,
  useHubRoster,
} from '@/features/scarces/hub-roster';
import type { HubRosterManageContext } from '@/features/scarces/hub-roster-row-actions';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import {
  formatCompactCount,
  formatPageDrawerJoinedFullLabel,
} from '@/lib/page-drawer-meta';
import { portfolioPath } from '@/lib/overlay-routes';
import { fallbackLabel } from '@/lib/profile-display';
import { SHEET_Z } from '@/lib/sheet-z';

/**
 * Hub twin of the guild facts drawer — access, activity stats, details.
 * Opened from the hero meta info control; stats come from the indexer rollup.
 */
export function HubFactsSheet({
  open,
  onClose,
  app,
  stats,
  onOpenCreators,
  onHandoffCreators,
}: {
  open: boolean;
  onClose: () => void;
  app: AppView;
  stats: AppStatsView | null;
  onOpenCreators: () => void;
  /** Replace this sheet with the roster. Skips the close slide. */
  onHandoffCreators?: () => void;
}) {
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const ownerProfiles = usePostAuthorProfiles(open ? [app.ownerId] : []);
  const ownerProfile = ownerProfiles[app.ownerId];
  const ownerLabel = collectionCreatorNameLine(
    app.ownerId,
    ownerProfile?.displayName
  );

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setClosing(false);
  }

  const requestClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
  }, [closing]);

  const handleClosed = useCallback(() => {
    setClosing(false);
    onClose();
  }, [onClose]);

  const keepPct = ((10000 - app.primarySaleBps) / 100)
    .toFixed(2)
    .replace(/\.?0+$/, '');
  const createdLabel = app.createdAtMs
    ? formatPageDrawerJoinedFullLabel(app.createdAtMs)
    : null;
  const categoryLine =
    app.categories.length > 0
      ? app.categories
          .map((category) => hubCategoryLabel(category) ?? category)
          .join(' · ')
      : null;
  const creatorCount =
    1 +
    app.moderators.length +
    (hubUsesCreatorRoster(app.creatorAccess) ? app.approvedCreators.length : 0);

  return (
    <OsHugSheet
      open={sheetOpen}
      onClose={requestClose}
      onClosed={handleClosed}
      chrome="facts"
      label="Hub"
      copy={app.title}
      closeAriaLabel="Close hub facts"
      backdropLabel="Close hub facts"
      zIndex={SHEET_Z.facts}
      panelClassName="guild-facts-sheet-panel os-sheet-cap-standard"
      bodyClassName="guild-facts-sheet-body"
    >
      <div className="guild-facts">
        <SheetFactSection title="Creators">
          <SheetFactRow
            label="Access"
            value={creatorAccessShort(app.creatorAccess)}
          />
          <SheetFactCopy>
            {creatorAccessLabel(app.creatorAccess)}.
          </SheetFactCopy>
          <SheetFactRow label="Commission" value={`${app.commissionPct}%`} />
          <SheetFactCopy>
            {app.primarySaleBps === 0
              ? 'The hub takes no cut — creators keep 100% of every primary sale.'
              : `The hub keeps ${app.commissionPct}% of each primary sale — creators keep ${keepPct}%.`}
          </SheetFactCopy>
          <SheetFactRow
            label="Roster"
            value={
              <button
                type="button"
                className="guild-facts-link group"
                onClick={() => {
                  if (onHandoffCreators) {
                    onHandoffCreators();
                    return;
                  }
                  onOpenCreators();
                  requestClose();
                }}
              >
                <SheetFactCount
                  count={formatCompactCount(creatorCount)}
                  unit={creatorCount === 1 ? 'creator' : 'creators'}
                />
                <ProtocolMotionArrow className="guild-facts-link-arrow" />
              </button>
            }
          />
        </SheetFactSection>

        <Divider variant="detail" />

        <SheetFactSection title="Activity">
          {stats ? (
            <>
              <SheetFactRow
                label="Drops"
                value={
                  <SheetFactCount
                    count={formatCompactCount(stats.dropsTotal)}
                  />
                }
              />
              <SheetFactRow
                label="Minted"
                value={
                  <SheetFactCount
                    count={formatCompactCount(stats.mintedTotal)}
                    unit={stats.mintedTotal === 1 ? 'item' : 'items'}
                  />
                }
              />
              <SheetFactRow
                label="Holders"
                value={
                  <SheetFactCount
                    count={formatCompactCount(stats.uniqueHolders)}
                    unit={stats.uniqueHolders === 1 ? 'account' : 'accounts'}
                  />
                }
              />
              <SheetFactRow
                label="Sales"
                value={
                  <SheetFactCount
                    count={formatCompactCount(stats.salesCount)}
                    unit={`· ${appVolumeNearLabel(stats.salesVolumeYocto)} NEAR`}
                  />
                }
              />
              <SheetFactRow
                label="On Market"
                value={
                  <SheetFactCount
                    count={formatCompactCount(stats.liveListings)}
                    unit={stats.liveListings === 1 ? 'listing' : 'listings'}
                  />
                }
              />
            </>
          ) : (
            <SheetFactCopy>Activity is still indexing.</SheetFactCopy>
          )}
        </SheetFactSection>

        <Divider variant="detail" />

        <SheetFactSection title="Details">
          <SheetFactRow
            label="Owner"
            value={
              <Link
                href={portfolioPath(app.ownerId)}
                className="guild-facts-link group"
                scroll={false}
                title={fallbackLabel(app.ownerId)}
                onClick={requestClose}
              >
                <span className="guild-facts-link-label">{ownerLabel}</span>
                <ProtocolMotionArrow className="guild-facts-link-arrow" />
              </Link>
            }
          />
          {createdLabel ? (
            <SheetFactRow label="Created" value={createdLabel} />
          ) : null}
          {categoryLine ? (
            <SheetFactRow label="Category" value={categoryLine} />
          ) : null}
          <SheetFactRow
            label="ID"
            value={<span className="guild-facts-id">{app.appId}</span>}
          />
        </SheetFactSection>
      </div>
    </OsHugSheet>
  );
}

/** Who publishes here — owner, moderators, approved creators. */
export function HubCreatorsSheet({
  open,
  onClose,
  app,
  manageContext = null,
  daoPropose = null,
  onRosterChanged,
  onRequestTransfer,
}: {
  open: boolean;
  onClose: () => void;
  app: AppView;
  manageContext?: HubRosterManageContext | null;
  daoPropose?: HubDaoOwnerPropose | null;
  onRosterChanged?: () => void;
  onRequestTransfer?: (accountId: string) => void;
}) {
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const [addKind, setAddKind] = useState<HubAddRosterKind | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [addMenuClosing, setAddMenuClosing] = useState(false);
  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const roster = useHubRoster(app, open);
  const profiles = usePostAuthorProfiles(
    open ? roster.map((row) => row.accountId) : []
  );

  const canAddModerator = Boolean(manageContext?.canManageModerators);
  const canAddCreator = Boolean(
    manageContext?.canManageCreators && manageContext.showCreatorRoster
  );
  const canAdd = canAddModerator || canAddCreator;
  const showOpenAccessHint = Boolean(
    manageContext?.canManageCreators && !manageContext.showCreatorRoster
  );
  const showRosterHint =
    hubRosterIsOwnerOnly(roster) && (canAddModerator || canAddCreator);

  const occupiedIds = useMemo(
    () =>
      roster.filter((row) => row.role !== 'owner').map((row) => row.accountId),
    [roster]
  );

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setClosing(false);
    } else {
      setAddKind(null);
      setAddMenuOpen(false);
      setAddMenuClosing(false);
    }
  }

  const requestClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
  }, [closing]);

  const handleClosed = useCallback(() => {
    setClosing(false);
    onClose();
  }, [onClose]);

  const openAdd = useCallback((kind: HubAddRosterKind) => {
    setAddMenuClosing(true);
    setAddKind(kind);
  }, []);

  const requestAdd = useCallback(() => {
    if (canAddCreator && canAddModerator) {
      setAddMenuClosing(false);
      setAddMenuOpen(true);
      return;
    }
    if (canAddCreator) setAddKind('creator');
    else if (canAddModerator) setAddKind('moderator');
  }, [canAddCreator, canAddModerator]);

  const addMenuItems = useMemo<ActionDrawerItem[]>(() => {
    const items: ActionDrawerItem[] = [];
    if (canAddCreator) {
      items.push({
        id: 'creator',
        label: 'Add creator',
        description: 'Can publish drops here',
        leading: <UserPlusIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => openAdd('creator'),
      });
    }
    if (canAddModerator) {
      items.push({
        id: 'moderator',
        label: 'Add moderator',
        description: 'Hub management and publish',
        leading: (
          <ShieldCheckIcon className="os-action-drawer-icon" aria-hidden />
        ),
        onSelect: () => openAdd('moderator'),
      });
    }
    return items;
  }, [canAddCreator, canAddModerator, openAdd]);

  return (
    <>
      <OsHugSheet
        open={sheetOpen}
        onClose={requestClose}
        onClosed={handleClosed}
        chrome="facts"
        label="Creators"
        copy={app.title}
        closeAriaLabel="Close creators"
        backdropLabel="Close creators"
        zIndex={SHEET_Z.facts}
        panelClassName="guild-facts-sheet-panel guild-members-sheet-panel os-sheet-cap-standard"
        bodyClassName="guild-facts-sheet-body"
        endAccessory={
          canAdd ? (
            <OsIconAction
              className="guild-members-add"
              ariaLabel="Add to roster"
              onClick={requestAdd}
            >
              <UserPlusFillIcon
                className="glass-sheet-icon-action-glyph glass-sheet-icon-action-glyph--discover"
                aria-hidden
              />
            </OsIconAction>
          ) : null
        }
      >
        {showOpenAccessHint ? (
          <p className="hub-manage-hint">
            Switch access to Approval or Invite to choose who can publish.
          </p>
        ) : null}
        <HubRosterList
          appId={app.appId}
          rows={roster}
          profiles={profiles}
          manageContext={manageContext}
          daoPropose={daoPropose}
          onRosterChanged={onRosterChanged}
          onRequestTransfer={onRequestTransfer}
          onRowNavigate={requestClose}
        />
        {showRosterHint ? (
          <p className="hub-manage-hint">
            Add moderators or approved creators with +.
          </p>
        ) : null}
      </OsHugSheet>

      <ActionDrawer
        open={addMenuOpen && !addMenuClosing}
        onClose={() => {
          if (addMenuClosing) return;
          setAddMenuClosing(true);
        }}
        onClosed={() => {
          setAddMenuClosing(false);
          setAddMenuOpen(false);
        }}
        label="Add to roster"
        copy={app.title}
        items={addMenuItems}
        zIndex={SHEET_Z.nestedConfirm}
      />

      <HubAddRosterSheet
        open={addKind !== null}
        kind={addKind ?? 'moderator'}
        appId={app.appId}
        ownerId={app.ownerId}
        occupiedIds={occupiedIds}
        daoPropose={daoPropose}
        onClose={() => setAddKind(null)}
        onAdded={onRosterChanged}
      />
    </>
  );
}
