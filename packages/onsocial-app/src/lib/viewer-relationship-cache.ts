import { createAppCache } from '@/lib/app-cache';

export type ViewerRelationshipSnapshot = {
  pageAccountId: string;
  viewerAccountId: string;
  viewerStanding: boolean;
  theyStandWithViewer: boolean;
  viewerEndorsed: boolean;
  viewerEndorsementTopics: string[];
};

const relationships = createAppCache<ViewerRelationshipSnapshot>({
  name: 'viewer-relationship',
  max: 200,
  ttlMs: 60_000,
  viewer: true,
});

function relationshipKey(
  viewerAccountId: string,
  pageAccountId: string
): string {
  return `${viewerAccountId.trim().toLowerCase()}\n${pageAccountId.trim().toLowerCase()}`;
}

export function readViewerRelationship(
  viewerAccountId: string,
  pageAccountId: string
): ViewerRelationshipSnapshot | undefined {
  return relationships.get(relationshipKey(viewerAccountId, pageAccountId));
}

export function writeViewerRelationship(
  snapshot: ViewerRelationshipSnapshot
): void {
  relationships.set(
    relationshipKey(snapshot.viewerAccountId, snapshot.pageAccountId),
    snapshot
  );
}

export function clearViewerRelationshipCacheForTests(): void {
  relationships.clear();
}
