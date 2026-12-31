/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildPathWithQuery,
  pushBrowserUrl,
  replaceBrowserQueryUrl,
} from './sync-browser-url-query';

describe('buildPathWithQuery', () => {
  it('returns pathname when params are empty', () => {
    expect(buildPathWithQuery('/discover', new URLSearchParams())).toBe(
      '/discover'
    );
  });

  it('appends encoded query string', () => {
    const params = new URLSearchParams();
    params.set('q', 'test user');
    expect(buildPathWithQuery('/discover', params)).toBe(
      '/discover?q=test+user'
    );
  });
});

describe('replaceBrowserQueryUrl', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('rewrites the query on the same path', () => {
    window.history.replaceState(null, '', '/discover');
    const params = new URLSearchParams('tab=hubs');
    expect(replaceBrowserQueryUrl('/discover', params)).toBe(true);
    expect(`${window.location.pathname}${window.location.search}`).toBe(
      '/discover?tab=hubs'
    );
  });

  it('leaves the address bar alone after the route has changed', () => {
    window.history.replaceState(null, '', '/@onsocial.testnet');
    expect(replaceBrowserQueryUrl('/discover', new URLSearchParams())).toBe(
      false
    );
    expect(window.location.pathname).toBe('/@onsocial.testnet');
  });
});

describe('pushBrowserUrl', () => {
  it('returns false when the URL is already current', () => {
    window.history.replaceState(null, '', '/discover');
    expect(pushBrowserUrl('/discover')).toBe(false);
  });
});
