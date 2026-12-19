'use client';

import { OsEmptyAction } from '@/lib/os-empty-action';

interface AccountErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function AccountError({ error, reset }: AccountErrorProps) {
  return (
    <main className="frame app-surface">
      <div className="portfolio-container panel-page">
        <div className="standing-panel-empty-state">
          <h1 className="standing-panel-empty-primary">Could not load page</h1>
          <p className="standing-panel-empty-secondary">
            {error.message || 'Try again in a moment.'}
          </p>
          <div className="standing-panel-empty-actions">
            <OsEmptyAction onClick={reset}>Retry</OsEmptyAction>
          </div>
        </div>
      </div>
    </main>
  );
}
