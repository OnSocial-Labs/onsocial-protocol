'use client';

import type { ReactNode } from 'react';
import { OsPageEnter } from '@/components/app/os-page-enter';

/**
 * App-switch enter — replays the shared two-layer page-enter on pathname hops
 * between OS apps while keeping search-param hops mounted.
 */
export default function AppTemplate({ children }: { children: ReactNode }) {
  return <OsPageEnter>{children}</OsPageEnter>;
}
