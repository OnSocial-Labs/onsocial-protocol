'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  EndorsementRecord,
  JobBuildInput,
  MaterialisedProfile,
  ProfileData,
  RelayResponse,
} from '@onsocial/sdk';
import {
  canAttemptPlatformRewardCredit,
  fetchPlatformRewardActionProgress,
} from '@onsocial/sdk';
import {
  upsertEndorsement,
  type EndorsementSubmitInput,
  type EndorsementWriteResult,
} from '@/lib/endorsements';
import type { Session } from '@onsocial/sdk/advanced';
import { useWallet } from '@/contexts/wallet-context';
import { createPortalOnSocialClient } from '@/lib/onsocial-client';
import { creditPortalReward, creditPortalSocialReward } from '@/lib/portal-rewards';
import {
  PORTAL_SOCIAL_SESSION_MISSING_MESSAGE,
  restorePortalSocialSession,
} from '@/lib/portal-social-session';
import { rethrowWalletActionError } from '@/lib/wallet-errors';
import {
  deriveStandingAccountsList,
  deriveStandingPresentation,
  hasViewerStandingOverride,
  reconcileStandingListFromApi,
  reconcileViewerStanding,
  recordViewerStanding,
  resolveViewerStanding,
  shouldFreshFetchStandingList,
  type ProfileSocialStandingShape,
  type StandingListSnapshot,
  type ViewerStandingLedger,
} from '@/lib/viewer-standing-ledger';
import type { StanceDetailKind } from '@/lib/profile-social-standings';
import type { StandingAccountSummary } from '@/lib/profile-social-standings';
import {
  buildClaimSupportBalanceTransaction,
  buildSupportProfileTransaction,
  sendPortalWalletTransaction,
} from '@/lib/social-spend-profile';
import { sendSupportEndorsementTransaction } from '@/lib/social-spend-endorsement';
import type { EndorsementSupportSubmitInput } from '@/lib/social-spend-endorsement';
const INDEXED_PROFILE_REFRESH_DELAYS_MS = [750, 2_000, 5_000] as const;
const PORTAL_ONAPI_PROXY_URL = '/api/onapi';

export interface ProfileSaveInput
  extends Omit<ProfileData, 'name' | 'bio' | 'avatar' | 'banner'> {
  name: string;
  bio?: string;
  avatar?: string | Blob | File | null;
  banner?: string | Blob | File | null;
}

export interface ProfileSaveResult {
  profile: MaterialisedProfile | null;
  response: RelayResponse;
}

export interface StandingUpdateResult {
  applied: boolean;
  response: RelayResponse;
}

interface PortalProfileResponse {
  accountId: string;
  profile: MaterialisedProfile | null;
  indexedProfile: Record<string, string> | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
}

interface ProfileRefreshExpectation {
  fields: Record<string, string>;
  pendingBlobFields: Record<string, string | undefined>;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Profile request failed';
}

function hasProfileFields(profile: MaterialisedProfile | null): boolean {
  if (!profile) return false;
  return Boolean(
    profile.name?.trim() ||
      profile.bio?.trim() ||
      profile.location?.trim() ||
      profile.avatar ||
      profile.banner ||
      Object.keys(profile.extra).length > 0
  );
}

function isBlobLike(value: unknown): value is Blob {
  return typeof Blob !== 'undefined' && value instanceof Blob;
}

function encodeProfileField(value: unknown): string | undefined {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function buildProfileRefreshExpectation(
  payload: ProfileData,
  current: MaterialisedProfile | null
): ProfileRefreshExpectation {
  const fields: Record<string, string> = {};
  const pendingBlobFields: Record<string, string | undefined> = {};

  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined || value === null) continue;
    if (isBlobLike(value)) {
      pendingBlobFields[key] = getMaterialisedProfileField(current, key);
      continue;
    }
    const encoded = encodeProfileField(value);
    if (encoded !== undefined) fields[key] = encoded;
  }

  return { fields, pendingBlobFields };
}

function buildOptimisticProfile(
  accountId: string,
  current: MaterialisedProfile | null,
  expected: ProfileRefreshExpectation,
  previewFields: Record<string, string> = {}
): MaterialisedProfile {
  const extra = { ...(current?.extra ?? {}) };
  const next: MaterialisedProfile = {
    ...(current ?? { extra: {} }),
    accountId,
    extra,
  };

  for (const [key, value] of Object.entries(expected.fields)) {
    switch (key) {
      case 'name':
        next.name = value;
        break;
      case 'bio':
        next.bio = value;
        break;
      case 'location':
        next.location = value;
        delete extra.location;
        break;
      case 'avatar':
        next.avatar = value;
        break;
      case 'banner':
        next.banner = value;
        break;
      case 'links':
        next.links = JSON.parse(value) as Record<string, string>;
        break;
      case 'tags':
        next.tags = JSON.parse(value) as string[];
        break;
      default:
        extra[key] = value;
        break;
    }
  }

  for (const [key, value] of Object.entries(previewFields)) {
    switch (key) {
      case 'avatar':
        next.avatar = value;
        break;
      case 'banner':
        next.banner = value;
        break;
      default:
        extra[key] = value;
        break;
    }
  }

  return next;
}

function buildOptimisticIndexedProfile(
  current: Record<string, string> | null,
  expected: ProfileRefreshExpectation
): Record<string, string> {
  return {
    ...(current ?? {}),
    ...expected.fields,
  };
}

function getMaterialisedProfileField(
  profile: MaterialisedProfile | null,
  key: string
): string | undefined {
  if (!profile) return undefined;
  switch (key) {
    case 'name':
      return profile.name;
    case 'bio':
      return profile.bio ?? '';
    case 'location':
      return profile.location ?? profile.extra.location;
    case 'avatar':
      return profile.avatar;
    case 'banner':
      return profile.banner;
    case 'links':
      return profile.links ? JSON.stringify(profile.links) : undefined;
    case 'tags':
      return profile.tags ? JSON.stringify(profile.tags) : undefined;
    default:
      return profile.extra[key];
  }
}

function profileMatchesExpected(
  profile: MaterialisedProfile | null,
  expected: ProfileRefreshExpectation
): boolean {
  if (!profile) return false;
  const fieldsMatch = Object.entries(expected.fields).every(
    ([key, value]) => getMaterialisedProfileField(profile, key) === value
  );
  const blobFieldsMatch = Object.entries(expected.pendingBlobFields).every(
    ([key, previousValue]) => {
      const nextValue = getMaterialisedProfileField(profile, key);
      return Boolean(nextValue) && nextValue !== previousValue;
    }
  );
  return fieldsMatch && blobFieldsMatch;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const AVATAR_CACHE_STORAGE_KEY = 'onsocial.portal.avatarUrls';
const avatarUrlMemoryCache = new Map<string, string>();

function isPersistableAvatarUrl(url: string): boolean {
  return url.startsWith('http://') || url.startsWith('https://');
}

function readCachedAvatarUrl(accountId: string): string | null {
  const fromMemory = avatarUrlMemoryCache.get(accountId);
  if (fromMemory) return fromMemory;

  if (typeof sessionStorage === 'undefined') return null;

  try {
    const parsed = JSON.parse(
      sessionStorage.getItem(AVATAR_CACHE_STORAGE_KEY) ?? '{}'
    ) as Record<string, string>;
    const url = parsed[accountId];
    if (url && isPersistableAvatarUrl(url)) {
      avatarUrlMemoryCache.set(accountId, url);
      return url;
    }
  } catch {
    // Ignore corrupt cache entries.
  }

  return null;
}

function writeCachedAvatarUrl(accountId: string, url: string | null): void {
  if (url && isPersistableAvatarUrl(url)) {
    avatarUrlMemoryCache.set(accountId, url);
  } else {
    avatarUrlMemoryCache.delete(accountId);
  }

  if (typeof sessionStorage === 'undefined') return;

  try {
    const parsed = JSON.parse(
      sessionStorage.getItem(AVATAR_CACHE_STORAGE_KEY) ?? '{}'
    ) as Record<string, string>;
    if (url && isPersistableAvatarUrl(url)) {
      parsed[accountId] = url;
    } else {
      delete parsed[accountId];
    }
    sessionStorage.setItem(AVATAR_CACHE_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore quota / privacy errors.
  }
}

async function fetchPortalProfile(
  accountId: string
): Promise<PortalProfileResponse> {
  const response = await fetch(
    `/api/profile?accountId=${encodeURIComponent(accountId)}`,
    { cache: 'no-store' }
  );
  const body = (await response.json().catch(() => null)) as
    | (Partial<PortalProfileResponse> & { error?: string; detail?: string })
    | null;

  if (!response.ok) {
    throw new Error(
      body?.detail ?? body?.error ?? `Profile query failed (${response.status})`
    );
  }

  return {
    accountId,
    profile: body?.profile ?? null,
    indexedProfile: body?.indexedProfile ?? null,
    avatarUrl: body?.avatarUrl ?? null,
    bannerUrl: body?.bannerUrl ?? null,
  };
}

export function useProfileState() {
  const {
    accountId,
    isConnected,
    connect,
    getSigningWallet,
    isBootstrappingSocialSession,
  } = useWallet();
  const [profile, setProfile] = useState<MaterialisedProfile | null>(null);
  const [indexedProfile, setIndexedProfile] = useState<Record<
    string,
    string
  > | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUpdatingStanding, setIsUpdatingStanding] = useState(false);
  const [isSupportingProfile, setIsSupportingProfile] = useState(false);
  const [isSupportingEndorsement, setIsSupportingEndorsement] = useState(false);
  const [isClaimingSupportBalance, setIsClaimingSupportBalance] =
    useState(false);
  const standingCountRef = useRef(0);
  const confirmedStandingRef = useRef<ViewerStandingLedger>(new Map());
  const pendingStandingRef = useRef<Set<string>>(new Set());
  const [standingSyncVersion, setStandingSyncVersion] = useState(0);
  const bumpStandingSync = useCallback(() => {
    setStandingSyncVersion((version) => version + 1);
  }, []);
  const cachedSessionRef = useRef<{
    accountId: string;
    session: Session;
  } | null>(null);
  const [isAuthorizingSession, setIsAuthorizingSession] = useState(false);
  const [hasSocialSession, setHasSocialSession] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latestLoadRef = useRef(0);
  const latestIndexedRefreshRef = useRef(0);
  const activeAccountIdRef = useRef<string | null>(null);
  const optimisticMediaUrlsRef = useRef<Record<string, string>>({});

  const revokeOptimisticMediaUrl = useCallback((field: string) => {
    const current = optimisticMediaUrlsRef.current[field];
    if (current) {
      URL.revokeObjectURL(current);
      delete optimisticMediaUrlsRef.current[field];
    }
  }, []);

  const setResolvedAvatarUrl = useCallback(
    (nextAvatarUrl: string | null) => {
      revokeOptimisticMediaUrl('avatar');
      setAvatarUrl(nextAvatarUrl);
    },
    [revokeOptimisticMediaUrl]
  );
  const setResolvedBannerUrl = useCallback(
    (nextBannerUrl: string | null) => {
      revokeOptimisticMediaUrl('banner');
      setBannerUrl(nextBannerUrl);
    },
    [revokeOptimisticMediaUrl]
  );

  const createOptimisticMediaPreviews = useCallback(
    (payload: ProfileData) => {
      const previews: Record<string, string> = {};

      for (const [field, value] of Object.entries(payload)) {
        if (isBlobLike(value)) {
          revokeOptimisticMediaUrl(field);
          const nextUrl = URL.createObjectURL(value);
          optimisticMediaUrlsRef.current[field] = nextUrl;
          previews[field] = nextUrl;
        } else if (typeof value === 'string' || value === null) {
          revokeOptimisticMediaUrl(field);
        }
      }

      return previews;
    },
    [revokeOptimisticMediaUrl]
  );

  const resolveCanonicalMediaPreviews = useCallback(() => {
    for (const field of Object.keys(optimisticMediaUrlsRef.current)) {
      revokeOptimisticMediaUrl(field);
    }
  }, [revokeOptimisticMediaUrl]);

  useEffect(() => {
    return () => {
      for (const url of Object.values(optimisticMediaUrlsRef.current)) {
        if (url) URL.revokeObjectURL(url);
      }
      optimisticMediaUrlsRef.current = {};
    };
  }, []);

  useEffect(() => {
    if (activeAccountIdRef.current === accountId) return;

    activeAccountIdRef.current = accountId ?? null;
    latestLoadRef.current += 1;
    latestIndexedRefreshRef.current += 1;
    confirmedStandingRef.current.clear();
    pendingStandingRef.current.clear();
    bumpStandingSync();
    resolveCanonicalMediaPreviews();
    setProfile(null);
    setIndexedProfile(null);
    setResolvedAvatarUrl(accountId ? readCachedAvatarUrl(accountId) : null);
    setResolvedBannerUrl(null);
    setError(null);
    setHasSocialSession(false);
    cachedSessionRef.current = null;
  }, [
    accountId,
    bumpStandingSync,
    resolveCanonicalMediaPreviews,
    setResolvedAvatarUrl,
    setResolvedBannerUrl,
  ]);

  const createClient = useCallback(
    () => createPortalOnSocialClient({ gatewayUrl: PORTAL_ONAPI_PROXY_URL }),
    []
  );

  useEffect(() => {
    let cancelled = false;

    if (!accountId || !isConnected) {
      setHasSocialSession(false);
      return () => {
        cancelled = true;
      };
    }

    void restorePortalSocialSession(accountId)
      .then((restored) => {
        if (!cancelled) {
          setHasSocialSession(Boolean(restored));
          if (restored) {
            cachedSessionRef.current = { accountId, session: restored };
          }
        }
      })
      .catch(() => {
        if (!cancelled) setHasSocialSession(false);
      });

    return () => {
      cancelled = true;
    };
  }, [accountId, isConnected, isBootstrappingSocialSession]);

  const getSocialSession = useCallback(async (): Promise<Session> => {
    if (!accountId || !isConnected) {
      throw new Error(
        'Connect your wallet before authorizing an OnSocial session.'
      );
    }

    const cached = cachedSessionRef.current;
    if (cached && cached.accountId === accountId) {
      setHasSocialSession(true);
      return cached.session;
    }

    const restored = await restorePortalSocialSession(accountId);
    if (restored) {
      cachedSessionRef.current = { accountId, session: restored };
      setHasSocialSession(true);
      return restored;
    }

    setIsAuthorizingSession(true);
    try {
      await connect();
      const session = await restorePortalSocialSession(accountId);
      if (!session) {
        throw new Error(PORTAL_SOCIAL_SESSION_MISSING_MESSAGE);
      }
      cachedSessionRef.current = { accountId, session };
      setHasSocialSession(true);
      return session;
    } finally {
      setIsAuthorizingSession(false);
    }
  }, [accountId, connect, isConnected]);

  const loadProfile = useCallback(async () => {
    if (!accountId || !isConnected) {
      setProfile(null);
      setIndexedProfile(null);
      setResolvedAvatarUrl(null);
      setResolvedBannerUrl(null);
      setError(null);
      setIsLoading(false);
      return null;
    }

    const loadId = latestLoadRef.current + 1;
    latestLoadRef.current = loadId;
    setIsLoading(true);
    setError(null);

    try {
      const result = await fetchPortalProfile(accountId);
      if (latestLoadRef.current === loadId) {
        setProfile(result.profile);
        setIndexedProfile(result.indexedProfile);
        setResolvedAvatarUrl(result.avatarUrl);
        setResolvedBannerUrl(result.bannerUrl);
        writeCachedAvatarUrl(accountId, result.avatarUrl);
      }
      return result.profile;
    } catch (err) {
      if (latestLoadRef.current === loadId) {
        setError(getErrorMessage(err));
        setProfile(null);
        setIndexedProfile(null);
        setResolvedAvatarUrl(null);
        setResolvedBannerUrl(null);
      }
      return null;
    } finally {
      if (latestLoadRef.current === loadId) {
        setIsLoading(false);
      }
    }
  }, [accountId, isConnected, setResolvedAvatarUrl, setResolvedBannerUrl]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const refreshIndexedProfileWhenReady = useCallback(
    (accountId: string, expected: ProfileRefreshExpectation) => {
      const refreshId = latestIndexedRefreshRef.current + 1;
      latestIndexedRefreshRef.current = refreshId;

      void (async () => {
        for (const delayMs of INDEXED_PROFILE_REFRESH_DELAYS_MS) {
          await delay(delayMs);
          if (latestIndexedRefreshRef.current !== refreshId) return;

          try {
            const result = await fetchPortalProfile(accountId);
            if (latestIndexedRefreshRef.current !== refreshId) return;

            if (profileMatchesExpected(result.profile, expected)) {
              setProfile(result.profile);
              setIndexedProfile(result.indexedProfile);
              resolveCanonicalMediaPreviews();
              setResolvedAvatarUrl(result.avatarUrl);
              setResolvedBannerUrl(result.bannerUrl);
              writeCachedAvatarUrl(accountId, result.avatarUrl);
              return;
            }
          } catch {
            // Keep the optimistic profile if background revalidation is slow.
          }
        }
      })();
    },
    [resolveCanonicalMediaPreviews, setResolvedAvatarUrl, setResolvedBannerUrl]
  );

  const saveProfile = useCallback(
    async (input: ProfileSaveInput): Promise<ProfileSaveResult> => {
      if (!accountId || !isConnected) {
        throw new Error('Connect your wallet before saving a profile.');
      }

      const {
        name: inputName,
        bio: inputBio,
        avatar,
        banner,
        ...customFields
      } = input;
      const name = inputName.trim();
      const bio = inputBio?.trim() ?? '';
      if (!name) {
        throw new Error('Profile name is required.');
      }

      setIsSaving(true);
      setError(null);

      try {
        const os = createClient();
        const session = await getSocialSession();
        os.attachSession(session);
        const payload: ProfileData = {
          ...customFields,
          name,
          bio,
        };

        if (avatar !== undefined) {
          payload.avatar = avatar || null;
        }
        if (banner !== undefined) {
          payload.banner = banner || null;
        }

        const currentProfile =
          profile?.accountId === accountId ? profile : null;
        const response = await os.profiles.update(payload, { wait: true });
        const rewardProgress = await fetchPlatformRewardActionProgress(
          accountId
        );
        const rewardProof = { txHash: response.txHash };
        if (canAttemptPlatformRewardCredit('profile_created', rewardProgress)) {
          creditPortalReward({
            accountId,
            action: 'profile_created',
            proof: rewardProof,
            session,
          });
        }
        creditPortalReward({
          accountId,
          action: 'daily_active',
          proof: rewardProof,
          session,
        });
        const expected = buildProfileRefreshExpectation(
          payload,
          currentProfile
        );
        const optimisticMediaPreviews = createOptimisticMediaPreviews(payload);
        const optimisticProfile = buildOptimisticProfile(
          accountId,
          currentProfile,
          expected,
          optimisticMediaPreviews
        );
        if (payload.avatar === null) {
          optimisticProfile.avatar = undefined;
        }
        if (payload.banner === null) {
          optimisticProfile.banner = undefined;
        }
        if (payload.location === null) {
          optimisticProfile.location = undefined;
          delete optimisticProfile.extra.location;
        }
        setProfile(optimisticProfile);
        setIndexedProfile((current) =>
          buildOptimisticIndexedProfile(current, expected)
        );
        if (optimisticMediaPreviews.avatar) {
          setAvatarUrl(optimisticMediaPreviews.avatar);
        } else if (payload.avatar === null) {
          setResolvedAvatarUrl(null);
          writeCachedAvatarUrl(accountId, null);
        } else if (typeof avatar === 'string') {
          setResolvedAvatarUrl(os.profiles.avatarUrl(optimisticProfile));
        }
        if (optimisticMediaPreviews.banner) {
          setBannerUrl(optimisticMediaPreviews.banner);
        } else if (payload.banner === null) {
          setResolvedBannerUrl(null);
        } else if (typeof banner === 'string') {
          setResolvedBannerUrl(os.profiles.bannerUrl(optimisticProfile));
        }
        refreshIndexedProfileWhenReady(accountId, expected);
        return { profile: optimisticProfile, response };
      } catch (err) {
        rethrowWalletActionError(err);
      } finally {
        setIsSaving(false);
      }
    },
    [
      accountId,
      createOptimisticMediaPreviews,
      createClient,
      getSocialSession,
      isConnected,
      profile,
      refreshIndexedProfileWhenReady,
      setResolvedBannerUrl,
      setResolvedAvatarUrl,
    ]
  );

  const updateStanding = useCallback(
    async (
      targetAccount: string,
      shouldStand: boolean,
      snapshot?: StandingListSnapshot
    ): Promise<StandingUpdateResult> => {
      if (!accountId || !isConnected) {
        throw new Error('Connect your wallet before updating standing.');
      }
      if (targetAccount === accountId) {
        throw new Error('You cannot stand with your own account.');
      }
      standingCountRef.current += 1;
      setIsUpdatingStanding(true);
      setError(null);
      pendingStandingRef.current.add(targetAccount);
      bumpStandingSync();

      try {
        const os = createClient();
        const session = await getSocialSession();
        os.attachSession(session);
        const response = shouldStand
          ? await os.standings.add(targetAccount, { wait: true })
          : await os.standings.remove(targetAccount, { wait: true });
        if (shouldStand) {
          creditPortalSocialReward({
            accountId,
            action: 'stand_given',
            targetAccountId: targetAccount,
            proof: { txHash: response.txHash },
            session,
          });
          creditPortalReward({
            accountId,
            action: 'mutual_stand_created',
            targetAccountId: targetAccount,
            proof: { txHash: response.txHash },
            session,
          });
        }
        recordViewerStanding(
          confirmedStandingRef.current,
          targetAccount,
          shouldStand,
          shouldStand ? snapshot : undefined
        );
        bumpStandingSync();
        return { applied: shouldStand, response };
      } catch (err) {
        rethrowWalletActionError(err);
      } finally {
        pendingStandingRef.current.delete(targetAccount);
        standingCountRef.current -= 1;
        if (standingCountRef.current === 0) {
          setIsUpdatingStanding(false);
        }
        bumpStandingSync();
      }
    },
    [accountId, bumpStandingSync, createClient, getSocialSession, isConnected]
  );

  const isStandingPendingForTarget = useCallback((targetAccountId: string) => {
    return pendingStandingRef.current.has(targetAccountId);
  }, []);

  const resolveViewerStandingForTarget = useCallback(
    (targetAccountId: string, apiStanding: boolean) =>
      resolveViewerStanding(
        confirmedStandingRef.current,
        targetAccountId,
        apiStanding
      ),
    []
  );

  const deriveProfileSocialStanding = useCallback(
    <T extends ProfileSocialStandingShape>(
      social: T,
      targetAccountId: string
    ): T =>
      deriveStandingPresentation(
        social,
        targetAccountId,
        confirmedStandingRef.current
      ),
    []
  );

  const reconcileStandingFromApi = useCallback(
    (targetAccountId: string, apiStanding: boolean) => {
      const reconciled = reconcileViewerStanding(
        confirmedStandingRef.current,
        targetAccountId,
        apiStanding
      );
      if (reconciled) {
        bumpStandingSync();
      }
    },
    [bumpStandingSync]
  );

  const shouldFreshFetchProfileSocial = useCallback(
    (targetAccountId: string) =>
      hasViewerStandingOverride(confirmedStandingRef.current, targetAccountId),
    []
  );

  const deriveStandingListAccounts = useCallback(
    (
      accounts: StandingAccountSummary[],
      kind: StanceDetailKind,
      listAccountId: string,
      viewerAccountId: string | null
    ) =>
      deriveStandingAccountsList({
        accounts,
        ledger: confirmedStandingRef.current,
        kind,
        listAccountId,
        viewerAccountId,
      }),
    []
  );

  const reconcileStandingListFromFetch = useCallback(
    (accounts: StandingAccountSummary[]) => {
      const changed = reconcileStandingListFromApi(
        confirmedStandingRef.current,
        accounts
      );
      if (changed) {
        bumpStandingSync();
      }
    },
    [bumpStandingSync]
  );

  const shouldFreshFetchStandingListFor = useCallback(
    (
      listAccountId: string,
      viewerAccountId: string | null,
      kind: StanceDetailKind
    ) =>
      shouldFreshFetchStandingList(
        confirmedStandingRef.current,
        listAccountId,
        viewerAccountId,
        kind
      ),
    []
  );

  const endorse = useCallback(
    async (
      targetAccount: string,
      input: EndorsementSubmitInput = {}
    ): Promise<EndorsementWriteResult> => {
      if (!accountId || !isConnected) {
        throw new Error('Connect your wallet before endorsing.');
      }
      if (targetAccount === accountId) {
        throw new Error('You cannot endorse your own account.');
      }

      setError(null);

      const { previousTopic, ...buildInput } = input;

      try {
        const os = createClient();
        const session = await getSocialSession();
        os.attachSession(session);
        const response = await upsertEndorsement(
          os.endorsements,
          targetAccount,
          buildInput,
          { previousTopic, wait: true, accountId }
        );
        let record: EndorsementRecord | null = null;
        try {
          record = await os.endorsements.get(targetAccount, {
            topic: buildInput.topic,
            issuer: accountId,
          });
        } catch {
          // Write succeeded — UI falls back to submit payload until refetch.
        }
        creditPortalSocialReward({
          accountId,
          action: 'endorsement_given',
          targetAccountId: targetAccount,
          topic: buildInput.topic,
          proof: { txHash: response.txHash },
          session,
        });
        return { response, record };
      } catch (err) {
        rethrowWalletActionError(err);
      }
    },
    [accountId, createClient, getSocialSession, isConnected]
  );

  const supportProfile = useCallback(
    async (targetAccount: string, amountYocto: string): Promise<string[]> => {
      if (!accountId || !isConnected) {
        throw new Error('Connect your wallet before sending support.');
      }
      if (targetAccount === accountId) {
        throw new Error('You cannot support your own profile.');
      }

      setError(null);
      setIsSupportingProfile(true);

      try {
        return await sendPortalWalletTransaction(
          getSigningWallet,
          buildSupportProfileTransaction(targetAccount, amountYocto)
        );
      } catch (err) {
        rethrowWalletActionError(err);
      } finally {
        setIsSupportingProfile(false);
      }
    },
    [accountId, getSigningWallet, isConnected]
  );

  const supportEndorsement = useCallback(
    async (input: EndorsementSupportSubmitInput): Promise<string[]> => {
      if (!accountId || !isConnected) {
        throw new Error('Connect your wallet before sending support.');
      }
      if (input.recipientAccountId === accountId) {
        throw new Error('You cannot support your own endorsement payout.');
      }

      setError(null);
      setIsSupportingEndorsement(true);

      try {
        return await sendSupportEndorsementTransaction(getSigningWallet, input);
      } catch (err) {
        rethrowWalletActionError(err);
      } finally {
        setIsSupportingEndorsement(false);
      }
    },
    [accountId, getSigningWallet, isConnected]
  );

  const claimSupportBalance = useCallback(async (): Promise<string[]> => {
    if (!accountId || !isConnected) {
      throw new Error('Connect your wallet before claiming support.');
    }

    setError(null);
    setIsClaimingSupportBalance(true);

    try {
      return await sendPortalWalletTransaction(
        getSigningWallet,
        buildClaimSupportBalanceTransaction()
      );
    } catch (err) {
      rethrowWalletActionError(err);
    } finally {
      setIsClaimingSupportBalance(false);
    }
  }, [accountId, getSigningWallet, isConnected]);

  const createJob = useCallback(
    async (
      input: JobBuildInput
    ): Promise<{ jobId: string; result: RelayResponse }> => {
      if (!accountId || !isConnected) {
        throw new Error('Connect your wallet before posting a role.');
      }
      const os = createClient();
      const session = await getSocialSession();
      os.attachSession(session);
      return os.jobs.create(input);
    },
    [accountId, createClient, getSocialSession, isConnected]
  );

  const removeJob = useCallback(
    async (jobId: string): Promise<RelayResponse> => {
      if (!accountId || !isConnected) {
        throw new Error('Connect your wallet before removing a role.');
      }
      const os = createClient();
      const session = await getSocialSession();
      os.attachSession(session);
      return os.jobs.remove(jobId);
    },
    [accountId, createClient, getSocialSession, isConnected]
  );

  const removeEndorsement = useCallback(
    async (targetAccount: string, topic?: string): Promise<RelayResponse> => {
      if (!accountId || !isConnected) {
        throw new Error('Connect your wallet before managing endorsements.');
      }

      setError(null);

      try {
        const os = createClient();
        const session = await getSocialSession();
        os.attachSession(session);
        return await os.endorsements.remove(targetAccount, {
          topic,
          wait: true,
        });
      } catch (err) {
        rethrowWalletActionError(err);
      }
    },
    [accountId, createClient, getSocialSession, isConnected]
  );

  const visibleProfile = profile?.accountId === accountId ? profile : null;
  const visibleIndexedProfile = visibleProfile ? indexedProfile : null;
  const isVisibleAccount =
    Boolean(accountId) &&
    (activeAccountIdRef.current === accountId ||
      activeAccountIdRef.current === null);
  const visibleAvatarUrl =
    isVisibleAccount && accountId
      ? (avatarUrl ?? readCachedAvatarUrl(accountId))
      : null;
  const visibleBannerUrl = visibleProfile ? bannerUrl : null;

  return {
    accountId,
    profile: visibleProfile,
    indexedProfile: visibleIndexedProfile,
    avatarUrl: visibleAvatarUrl,
    bannerUrl: visibleBannerUrl,
    hasProfile: hasProfileFields(visibleProfile),
    isLoading,
    isSaving,
    isUpdatingStanding,
    isSupportingProfile,
    isSupportingEndorsement,
    isClaimingSupportBalance,
    isAuthorizingSession: isAuthorizingSession || isBootstrappingSocialSession,
    hasSocialSession,
    error,
    refreshProfile: loadProfile,
    saveProfile,
    updateStanding,
    standingSyncVersion,
    isStandingPendingForTarget,
    resolveViewerStandingForTarget,
    deriveProfileSocialStanding,
    reconcileStandingFromApi,
    shouldFreshFetchProfileSocial,
    deriveStandingListAccounts,
    reconcileStandingListFromFetch,
    shouldFreshFetchStandingListFor,
    createJob,
    removeJob,
    endorse,
    removeEndorsement,
    supportProfile,
    supportEndorsement,
    claimSupportBalance,
  };
}
