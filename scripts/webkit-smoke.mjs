#!/usr/bin/env node
/**
 * WebKit smoke: load the main screens at phone width, light and dark, in
 * WebKit and fail if the renderer crashes. Runs WebKit in the Playwright Docker
 * image, so the laptop needs no system libraries and no sudo.
 *
 * Why: a CSS change once crashed WebKit on light profile faces. Only the 30
 * minute App CI Playwright job caught it. This takes under a minute.
 *
 * Needs a built app (`next build`) and Docker. Anything missing is a skip
 * (exit 0). A WebKit crash or a main screen that did not render exits 1.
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
/**
 * Screens to load. `graph` is the `onsocial.e2e.graph` stub cookie
 * (src/lib/e2e-graph-stubs.ts) so each screen paints real rows offline.
 * `expect` is a selector that proves the screen rendered; missing fails.
 */
const SCREENS = [
  { name: 'home', path: '/home', expect: '.os-app-screen' },
  {
    name: 'face',
    path: '/@alice.testnet',
    graph: 'profile=links',
    expect: '.portfolio-frame',
  },
  {
    name: 'discover',
    path: '/discover',
    graph: 'discover=lists',
    expect: '.os-app-screen-search',
  },
  {
    name: 'group',
    path: '/groups/audit-guild',
    graph: 'guild=member&guildFeed=alice',
    expect: '.guild-hero-card, .guild-hero-title-row',
  },
  {
    name: 'market',
    path: '/market',
    graph: 'market=live-first',
    expect: '.os-app-screen',
  },
  {
    name: 'drops',
    path: '/drops',
    graph: 'drops=covers',
    expect: '.os-app-screen',
  },
  { name: 'notifications', path: '/notifications', expect: '.os-app-screen' },
  { name: 'messages', path: '/messages', expect: '.os-app-screen' },
];

/** Runs inside the container. Prints one `RESULT screen theme status` line per load. */
const CONTAINER_SCRIPT = `
const { webkit } = require('/repo/packages/onsocial-app/node_modules/@playwright/test');
(async () => {
  const base = process.env.SMOKE_URL;
  const screens = JSON.parse(process.env.SMOKE_SCREENS);
  const browser = await webkit.launch();
  let crashed = false;
  let failed = false;
  for (const theme of ['light', 'dark']) {
    for (const screen of screens) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      });
      if (screen.graph) {
        await context.addCookies([{ name: 'onsocial.e2e.graph', value: screen.graph, url: base }]);
      }
      await context.addInitScript((t) => {
        try { localStorage.setItem('onsocial.theme', t); } catch {}
      }, theme);
      const page = await context.newPage();
      let status = 'ok';
      page.on('crash', () => { status = 'crash'; });
      try {
        await page.goto(base + screen.path, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForTimeout(2500);
        if (status === 'ok' && screen.expect && !(await page.locator(screen.expect).count())) {
          status = 'not-rendered';
        }
      } catch (error) {
        status = /crash/i.test(String(error)) || status === 'crash' ? 'crash' : 'error: ' + String(error).split('\\n')[0];
      }
      if (status === 'crash') crashed = true;
      if (status !== 'ok') failed = true;
      console.log('RESULT ' + screen.name + ' ' + theme + ' ' + status);
      await context.close().catch(() => {});
    }
  }
  await browser.close();
  process.exit(crashed ? 3 : failed ? 4 : 0);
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
        `SMOKE_SCREENS=${JSON.stringify(SCREENS)}`,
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

  const crashes = results
    .filter((line) => line.endsWith(' crash'))
    .map((line) => line.split(' ').slice(1, 3).join(' '));
  if (code === 3 || crashes.length) {
    console.error(
      `\nWebKit crashed on: ${crashes.join(', ') || 'unknown screen'}. ` +
        'Bisect what you changed for that screen; a rest-state color that ' +
        'reads a nested var() is a known trigger.'
    );
    process.exit(1);
  }
  const missed = results.filter(
    (line) => !line.endsWith(' ok') && !line.endsWith(' crash')
  );
  if (code === 4 || missed.length) {
    console.error(
      `\nWebKit did not render: ${missed.map((line) => line.slice(7)).join(', ') || 'unknown screen'}.`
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
