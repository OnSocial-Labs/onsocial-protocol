'use client';

import type { ReactNode } from 'react';
import { OsPageEnter } from '@/components/app/os-page-enter';

/**
 * Shared page-enter surface for profile / DAO routes (`/@account`).
 */
export default function AccountTemplate({ children }: { children: ReactNode }) {
  return <OsPageEnter>{children}</OsPageEnter>;
}
