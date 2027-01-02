'use client';

import { useEffect, useState } from 'react';
import {
  subscribePersonalPostDeleted,
  subscribePersonalPostDeleteFailed,
} from '@/features/home/personal-post-delete';

/** Bump when a personal post/article is marked deleted or restored. */
export function usePersonalPostDeleteEpoch(): number {
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    const bump = () => setEpoch((value) => value + 1);
    const stopDeleted = subscribePersonalPostDeleted(bump);
    const stopFailed = subscribePersonalPostDeleteFailed(bump);
    return () => {
      stopDeleted();
      stopFailed();
    };
  }, []);
  return epoch;
}
