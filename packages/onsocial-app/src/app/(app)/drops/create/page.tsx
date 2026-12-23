import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { CreateDropPanel } from '@/features/scarces/create-drop-panel';
import {
  DROP_FORM_DRAFT_COOKIE,
  dropFormDraftFromCookie,
} from '@/features/scarces/drop-form-draft';
import { DROP_CREATE_SERIES_PARAM, MARKET_APP_PARAM } from '@/lib/app-routes';
import {
  APP_WALLET_ACCOUNT_HINT_COOKIE,
  walletAccountHintFromCookie,
} from '@/lib/wallet-account-hint';

export const metadata: Metadata = {
  title: 'New drop • OnSocial',
  description: 'Create a supply-capped collection drop on OnSocial.',
};

type CreateDropPageProps = {
  searchParams?: Promise<{
    [MARKET_APP_PARAM]?: string | string[];
    [DROP_CREATE_SERIES_PARAM]?: string | string[];
    template?: string | string[];
  }>;
};

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
}

export default async function CreateDropPage({
  searchParams,
}: CreateDropPageProps) {
  const [params, jar] = await Promise.all([searchParams, cookies()]);
  const hintAccountId = walletAccountHintFromCookie(
    jar.get(APP_WALLET_ACCOUNT_HINT_COOKIE)?.value
  );
  const initialDraft = dropFormDraftFromCookie(
    jar.get(DROP_FORM_DRAFT_COOKIE)?.value,
    hintAccountId
  );
  return (
    <CreateDropPanel
      app={firstParam(params?.[MARKET_APP_PARAM])}
      series={firstParam(params?.[DROP_CREATE_SERIES_PARAM])}
      template={firstParam(params?.template)}
      initialDraft={initialDraft}
      signedInHint={hintAccountId != null}
    />
  );
}
