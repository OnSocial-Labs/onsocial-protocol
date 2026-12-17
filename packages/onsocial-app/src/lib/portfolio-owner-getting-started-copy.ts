import type { PortfolioOwnerGettingStartedStepId } from '@/lib/portfolio-owner-getting-started';
import { APP_ACCESS_COPY } from '@/lib/app-access-copy';
import { DOCK_CONNECT_CTA } from '@/components/wallet/dock-connect-voice';

export const PORTFOLIO_OWNER_DISCONNECTED_STATUS =
  'Connect to name and edit your page.';

/** Compact face track — one row, quiet text actions. */
export const PORTFOLIO_OWNER_GETTING_STARTED_STEP_SHORT: Record<
  PortfolioOwnerGettingStartedStepId,
  string
> = {
  session: APP_ACCESS_COPY.allowAccessLabel,
  name: 'Name page',
  post: 'First post',
  stand: 'Stand',
};

export const PORTFOLIO_OWNER_GETTING_STARTED_SESSION_HINT =
  APP_ACCESS_COPY.menuAttention;

export const PORTFOLIO_OWNER_GETTING_STARTED_DISMISS = 'Dismiss';

export const PORTFOLIO_OWNER_DISCONNECTED_CONNECT_CTA = DOCK_CONNECT_CTA;