'use client';

import { useSyncExternalStore } from 'react';
import {
  readReplyDockNow,
  subscribeReadReplyDock,
} from '@/features/home/reader-dock-back';

/** A place-stack Read is showing its reply thread. */
export function useReadReplyDock(): boolean {
  return useSyncExternalStore(
    subscribeReadReplyDock,
    readReplyDockNow,
    () => false
  );
}
