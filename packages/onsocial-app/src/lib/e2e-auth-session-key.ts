/**
 * Playwright reads this flag without loading the mock signer.
 * The signer imports the SDK, and Playwright cannot resolve that package root.
 */
export const E2E_AUTH_SESSION_KEY = 'onsocial.e2e.authSession';
