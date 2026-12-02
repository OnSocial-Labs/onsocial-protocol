'use client';

import { useEffect, useState } from 'react';
import { Divider, GiftFillIcon } from '@onsocial/ui';
import { DaoOrgHugSheet } from '@/features/protocol/dao-org-hug-sheet';
import {
  formatTreasuryAssetCompact,
  formatTreasuryAssetExact,
  isNearTreasuryAsset,
} from '@/features/protocol/dao-treasury-format';
import { fetchProtocolDaoTransferAssets } from '@/features/protocol/protocol-dao-context-client';
import {
  readDaoTreasuryCache,
  writeDaoTreasuryCache,
} from '@/lib/dao-workspace-prefetch';
import {
  nearAccountExplorerHref,
  nearFtExplorerHref,
} from '@/lib/app-near-account-facts';
import { formatSocialCompact } from '@/lib/format-social-balance';
import type { ProtocolDaoTransferAsset } from '@/lib/protocol-dao-transfer-assets';
import { fetchProfileSupportBalanceYocto } from '@/lib/social-spend-profile';

function treasuryAssetExplorerHref(
  asset: ProtocolDaoTransferAsset,
  accountId: string
): string {
  if (isNearTreasuryAsset(asset)) {
    return nearAccountExplorerHref(accountId);
  }
  return nearFtExplorerHref(asset.tokenId);
}

/**
 * DAO treasury — wallet balances + Support pot (claim moves pot → wallet).
 */
export function DaoTreasurySheet({
  open,
  daoAccountId,
  daoName,
  canProposeClaim = false,
  onProposeClaim,
  onClose,
}: {
  open: boolean;
  daoAccountId: string;
  daoName?: string;
  canProposeClaim?: boolean;
  /** Live Support pot from this sheet's fresh fetch — confirm must use this. */
  onProposeClaim?: (supportYocto: bigint) => void;
  onClose: () => void;
}) {
  const cachedTreasury = readDaoTreasuryCache(daoAccountId);
  const [assets, setAssets] = useState<ProtocolDaoTransferAsset[] | null>(
    () => cachedTreasury?.assets ?? null
  );
  const [supportYocto, setSupportYocto] = useState<bigint | null>(() =>
    cachedTreasury ? BigInt(cachedTreasury.supportYocto) : null
  );
  const [pending, setPending] = useState(() => cachedTreasury == null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const cached = readDaoTreasuryCache(daoAccountId);
    if (cached) {
      queueMicrotask(() => {
        if (cancelled) return;
        setAssets(cached.assets);
        setSupportYocto(BigInt(cached.supportYocto));
        setPending(false);
        setError(null);
      });
    } else {
      queueMicrotask(() => {
        if (!cancelled) {
          setPending(true);
          setError(null);
        }
      });
    }
    void Promise.all([
      fetchProtocolDaoTransferAssets(daoAccountId),
      fetchProfileSupportBalanceYocto(daoAccountId, { fresh: true }).catch(
        () => 0n
      ),
    ])
      .then(([nextAssets, nextSupport]) => {
        if (cancelled) return;
        writeDaoTreasuryCache(daoAccountId, {
          assets: nextAssets,
          supportYocto: nextSupport.toString(),
        });
        setAssets(nextAssets);
        setSupportYocto(nextSupport);
        setPending(false);
      })
      .catch((cause) => {
        if (cancelled) return;
        if (readDaoTreasuryCache(daoAccountId)) {
          setPending(false);
          return;
        }
        setPending(false);
        setError(
          cause instanceof Error ? cause.message : 'Could not load treasury.'
        );
      });
    return () => {
      cancelled = true;
    };
  }, [open, daoAccountId]);

  const hasAssets = Boolean(assets && assets.length > 0);
  const hasSupport = supportYocto != null && supportYocto > 0n;
  const empty =
    !pending &&
    !error &&
    assets != null &&
    supportYocto != null &&
    !hasAssets &&
    !hasSupport;

  return (
    <DaoOrgHugSheet
      daoAccountId={daoAccountId}
      open={open}
      onClose={onClose}
      title="Treasury"
      subtitle={daoName?.trim() || daoAccountId}
      closeAriaLabel="Close treasury"
      contentClassName="dao-treasury-sheet"
    >
      {pending && assets == null ? (
        <p className="dao-treasury-empty">Loading balances…</p>
      ) : null}

      {error ? (
        <p className="dao-treasury-error" role="alert">
          {error}
        </p>
      ) : null}

      {empty ? (
        <p className="dao-treasury-empty">No spendable balances found.</p>
      ) : null}

      {hasSupport ? (
        <section className="dao-treasury-section" aria-label="Support pot">
          <h2 className="dao-treasury-section-title">Support pot</h2>
          <div className="standing-list dao-treasury-list">
            {canProposeClaim && onProposeClaim ? (
              <button
                type="button"
                className="standing-row dao-treasury-token-row dao-treasury-claim-row"
                onClick={() => onProposeClaim(supportYocto!)}
              >
                <span className="standing-row-main">
                  <span className="standing-row-copy">
                    <span className="standing-row-head">
                      <span className="standing-row-name-row">
                        <GiftFillIcon
                          className="dao-treasury-claim-icon"
                          aria-hidden
                        />
                        <span className="standing-row-name">SOCIAL</span>
                      </span>
                      <span className="standing-row-handle">
                        Visitor Support · Propose claim
                      </span>
                    </span>
                  </span>
                </span>
                <span className="standing-row-aside">
                  <span className="dao-treasury-balance">
                    {formatSocialCompact(supportYocto!.toString())}
                  </span>
                </span>
              </button>
            ) : (
              <div className="standing-row">
                <div className="standing-row-main">
                  <div className="standing-row-copy">
                    <div className="standing-row-head">
                      <span className="standing-row-name">SOCIAL</span>
                      <span className="standing-row-handle">
                        Visitor Support · unclaimed
                      </span>
                    </div>
                  </div>
                </div>
                <div className="standing-row-aside">
                  <span className="dao-treasury-balance">
                    {formatSocialCompact(supportYocto!.toString())}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>
      ) : null}

      {hasAssets ? (
        <section className="dao-treasury-section" aria-label="Wallet">
          <h2 className="dao-treasury-section-title">Wallet</h2>
          <div className="standing-list dao-treasury-list">
            {assets!.map((asset, index) => {
              const exact = formatTreasuryAssetExact(asset);
              const name = asset.name.trim();
              const symbol = asset.symbol.trim();
              return (
                <div key={asset.tokenId || 'near'}>
                  {index > 0 ? <Divider variant="item" /> : null}
                  <a
                    className="standing-row dao-treasury-token-row"
                    href={treasuryAssetExplorerHref(asset, daoAccountId)}
                    target="_blank"
                    rel="noreferrer"
                    title={exact}
                    aria-label={`${exact} on Nearblocks`}
                  >
                    <span className="standing-row-main">
                      <span className="standing-row-copy">
                        <span className="standing-row-head">
                          <span className="standing-row-name">{symbol}</span>
                          {name && name !== symbol ? (
                            <span className="standing-row-handle">{name}</span>
                          ) : null}
                        </span>
                      </span>
                    </span>
                    <span className="standing-row-aside">
                      <span className="dao-treasury-balance">
                        {formatTreasuryAssetCompact(asset)}
                      </span>
                    </span>
                  </a>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
    </DaoOrgHugSheet>
  );
}
