'use client';

import { useSyncExternalStore } from 'react';
import {
  readHeldPostcardReturnRecord,
  subscribeHeldPostcardReturn,
  type HeldPostcardReturnRecord,
} from '@/features/scarces/held-postcard-return';

const serverRecord = (): HeldPostcardReturnRecord | null => null;

/** Saved postcard return for this tab. Server and the first hydrate see none. */
export function useHeldPostcardReturnRecord(): HeldPostcardReturnRecord | null {
  return useSyncExternalStore(
    subscribeHeldPostcardReturn,
    readHeldPostcardReturnRecord,
    serverRecord
  );
}
