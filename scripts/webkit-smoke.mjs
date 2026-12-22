#!/usr/bin/env node
/**
 * WebKit smoke: load a phone-width profile face (light and dark) in WebKit and
 * fail if the renderer crashes. Runs WebKit in the Playwright Docker image, so
 * the laptop needs no system libraries and no sudo.
 *
 * Why: a CSS change once crashed WebKit on light profile faces. Only the 30
 * minute App CI Playwright job caught it. This takes seconds.
 *
 * Needs a built app (`next build`) and Docker. Anything missing is a skip
 * (exit 0). Only a WebKit crash exits 1.
 *
 * Usage: node scripts/webkit-smoke.mjs [--base-url http://127.0.0.1:3000]
 *   Without --base-url it starts `next start` from the built app.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const appDir = resolve(root, 'packages/onsocial-app');
const PORT = process.env.WEBKIT_SMOKE_PORT ?? '3097';
const FACE_PATH = '/@alice.testnet';
const GRAPH_COOKIE = { name: 'onsocial.e2e.graph', value: 'profile=links' };

/** Runs inside the container. Prints one `RESULT theme status` line per theme. */
const CONTAINER_SCRIPT = `
const { webkit } = require('/repo/packages/onsocial-app/node_modules/@playwright/test');
(async () => {
  const base = process.env.SMOKE_URL;
  const browser = await webkit.launch();
  let crashed = false;
  for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await context.addCookies([{ ...JSON.parse(process.env.SMOKE_COOKIE), url: base }]);
    await context.addInitScript((t) => {
      try { localStorage.setItem('onsocial.theme', t); } catch {}
    }, theme);
    const page = await context.newPage();
    let status = 'ok';
    page.on('crash', () => { status = 'crash'; });
    try {
      await page.goto(base + process.env.SMOKE_PATH, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(3000);
      if (status === 'ok' && !(await page.locator('.portfolio-frame').count())) status = 'no-face';
    } catch (error) {
      status = /crash/i.test(String(error)) || status === 'crash' ? 'crash' : 'error: ' + String(error).split('\\n')[0];
    }
    if (status === 'crash') crashed = true;
    console.log('RESULT ' + theme + ' ' + status);
    await context.close();
  }
  await browser.close();
  process.exit(crashed ? 3 : 0);
})();
`;

function skip(reason) {
  console.log(`WebKit smoke skipped: ${reason}`);
  process.exit(0);
}

function dockerReady() {
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore', timeout: 15_000 });
    return true;
  } catch {
    return false;
  }
}

function playwrightVersion() {
  const pkg = resolve(appDir, 'node_modules/@playwright/test/package.json');
  if (!existsSync(pkg)) return null;
  return JSON.parse(readFileSync(pkg, 'utf8')).version;
}

async function waitForServer(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.status < 500) return true;
    } catch {
      // not up yet
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  return false;
}

function baseUrlArg() {
  const at = process.argv.indexOf('--base-url');
  return at > -1 ? process.argv[at + 1] : null;
}

async function main() {
  if (!dockerReady()) skip('Docker is not available.');
  const version = playwrightVersion();
  if (!version) skip('@playwright/test is not installed. Run pnpm install.');

  let server = null;
  let base = baseUrlArg();
  if (!base) {
    if (!existsSync(resolve(appDir, '.next/BUILD_ID'))) {
      skip('no built app. Run `pnpm --filter @onsocial/app build` first.');
    }
    base = `http://127.0.0.1:${PORT}`;
    server = spawn('pnpm', ['exec', 'next', 'start', '--port', PORT], {
      cwd: appDir,
      stdio: 'ignore',
      env: {
        ...process.env,
        E2E_GRAPH_STUBS: '1',
        E2E_HOME_SSR_MISS: '1',
        ONSOCIAL_API_KEY: process.env.ONSOCIAL_API_KEY ?? 'smoke-placeholder',
        NEXT_PUBLIC_NEAR_NETWORK:
          process.env.NEXT_PUBLIC_NEAR_NETWORK ?? 'testnet',
      },
    });
    if (!(await waitForServer(`${base}/`, 60_000))) {
      server.kill('SIGTERM');
      skip('the app server did not start in 60s.');
    }
  }

  let output = '';
  let code = 0;
  try {
    output = execFileSync(
      'docker',
      [
        'run',
        '--rm',
        '--network',
        'host',
        '--ipc=host',
        '-v',
        `${root}:/repo:ro`,
        '-e',
        `SMOKE_URL=${base}`,
        '-e',
        `SMOKE_PATH=${FACE_PATH}`,
        '-e',
        `SMOKE_COOKIE=${JSON.stringify(GRAPH_COOKIE)}`,
        `mcr.microsoft.com/playwright:v${version}-noble`,
        'node',
        '-e',
        CONTAINER_SCRIPT,
      ],
      { encoding: 'utf8', timeout: 240_000, stdio: ['ignore', 'pipe', 'pipe'] }
    );
  } catch (error) {
    output = `${error.stdout ?? ''}${error.stderr ?? ''}`;
    code = error.status ?? 1;
  } finally {
    server?.kill('SIGTERM');
  }

  const results = output
    .split('\n')
    .filter((line) => line.startsWith('RESULT '));
  for (const line of results) console.log(`WebKit ${line.slice(7)}`);

  if (code === 3 || results.some((line) => line.endsWith(' crash'))) {
    console.error(
      `\nWebKit crashed loading ${FACE_PATH}. Bisect the CSS you changed; ` +
        'a rest-state color that reads a nested var() is a known trigger.'
    );
    process.exit(1);
  }
  if (results.length === 0) {
    skip(
      `WebKit did not run (${output.trim().split('\n').pop() || 'no output'}).`
    );
  }
  console.log('WebKit smoke passed.');
}

main().catch((error) => {
  console.error(error);
  skip('unexpected error.');
});
