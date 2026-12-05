import type { Metadata } from 'next';
import { OsAppChromePage } from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { APP_HOME_PATH } from '@/lib/app-routes';

export const metadata: Metadata = {
  title: 'Messages • OnSocial',
  description: 'Private messages are coming back soon.',
};

/**
 * v2 mailbox is off until v3. First paint is this empty state — no fetch,
 * no skeleton, no composer.
 */
export default function MessagesPage() {
  return (
    <OsAppScreen
      title="Messages"
      compactChrome
      dockBack
      backFallbackHref={APP_HOME_PATH}
      leading={null}
      glassChrome
      heading={<p className="os-app-screen-title">Messages</p>}
    >
      <OsAppChromePage>
        <div className="standing-panel-empty-block is-centered">
          <div className="standing-panel-empty-state">
            <p className="standing-panel-empty-primary">
              Messages are coming back soon.
            </p>
          </div>
        </div>
      </OsAppChromePage>
    </OsAppScreen>
  );
}
