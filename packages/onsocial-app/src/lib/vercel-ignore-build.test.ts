import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../scripts/vercel-ignore-build.sh'
);
const vercelJson = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../vercel.json'
);

const dirs: string[] = [];

/**
 * Environment without GIT_*. A pre-push hook in a linked worktree exports an
 * absolute GIT_DIR, which would send these scratch repos' commits into the
 * real checkout.
 */
function scratchEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
  ) as NodeJS.ProcessEnv;
}

function git(cwd: string, args: string[]) {
  execFileSync('git', args, { cwd, stdio: 'pipe', env: scratchEnv() });
}

function commit(cwd: string, message: string) {
  git(cwd, ['add', '-A']);
  git(cwd, ['commit', '-m', message]);
}

function ignoreStatus(cwd: string, env?: NodeJS.Dict<string>): number {
  const merged: NodeJS.ProcessEnv = { ...scratchEnv(), ...env };
  if (!env || !Object.prototype.hasOwnProperty.call(env, 'VERCEL_ENV')) {
    delete merged.VERCEL_ENV;
  }
  try {
    execFileSync('sh', [script], {
      cwd,
      stdio: 'pipe',
      timeout: 20_000,
      env: merged,
    });
    return 0;
  } catch (error) {
    const status = (error as { status?: number }).status;
    return typeof status === 'number' ? status : 1;
  }
}

function initRepo(): string {
  const cwd = mkdtempSync(join(tmpdir(), 'app-ignore-'));
  dirs.push(cwd);
  git(cwd, ['init']);
  git(cwd, ['config', 'user.email', 'dev@onsocial.id']);
  git(cwd, ['config', 'user.name', 'OnSocial']);
  git(cwd, ['config', 'commit.gpgsign', 'false']);
  git(cwd, ['config', 'core.hooksPath', '/dev/null']);
  mkdirSync(join(cwd, 'packages/onsocial-app'), { recursive: true });
  writeFileSync(join(cwd, 'packages/onsocial-app/keep.txt'), 'app\n');
  commit(cwd, 'init');
  return cwd;
}

function dropGit(cwd: string) {
  rmSync(join(cwd, '.git'), { recursive: true, force: true });
}

async function listenGithubCommit(files: string[]): Promise<{
  api: string;
  close: () => void;
}> {
  const child: ChildProcess = spawn(
    process.execPath,
    [
      '-e',
      `const http = require('node:http');
const files = JSON.parse(process.argv[1]);
const server = http.createServer((req, res) => {
  const url = req.url || '';
  if (!url.startsWith('/repos/OnSocial-Labs/onsocial-protocol/commits/')) {
    res.statusCode = 404;
    res.end('missing');
    return;
  }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({
    sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    parents: [{ sha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' }],
    files: files.map((filename) => ({ filename })),
  }));
});
server.listen(0, '127.0.0.1', () => {
  process.stdout.write(String(server.address().port) + '\\n');
});`,
      JSON.stringify(files),
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const port = await new Promise<string>((resolve, reject) => {
    let buf = '';
    child.stdout?.on('data', (chunk: Buffer | string) => {
      buf += chunk.toString();
      const line = buf.split('\n')[0];
      if (line) resolve(line);
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (!buf.trim()) {
        reject(new Error(`github mock exited ${code}`));
      }
    });
  });
  return {
    api: `http://127.0.0.1:${port}`,
    close: () => {
      child.kill();
    },
  };
}

function nongitEnv(api: string): NodeJS.Dict<string> {
  return {
    VERCEL_GIT_COMMIT_SHA: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    VERCEL_GIT_REPO_OWNER: 'OnSocial-Labs',
    VERCEL_GIT_REPO_SLUG: 'onsocial-protocol',
    VERCEL_IGNORE_GITHUB_API: api,
  };
}

describe('vercel ignore build', () => {
  afterEach(() => {
    for (const cwd of dirs.splice(0)) {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('is the app vercel.json ignore command', () => {
    const config = JSON.parse(readFileSync(vercelJson, 'utf8')) as {
      ignoreCommand?: string;
    };
    expect(config.ignoreCommand).toBe('sh scripts/vercel-ignore-build.sh');
  });

  it('builds without a parent commit and when watched paths change', () => {
    const cwd = initRepo();
    expect(ignoreStatus(cwd)).toBe(1);

    writeFileSync(join(cwd, 'README.md'), 'docs\n');
    commit(cwd, 'docs');
    expect(ignoreStatus(join(cwd, 'packages/onsocial-app'))).toBe(0);

    for (const file of [
      'packages/onsocial-app/src.txt',
      'packages/onsocial-rpc/src.txt',
      'packages/onsocial-sdk/src.txt',
      'packages/onsocial-text-card/src.txt',
      'packages/onsocial-ui/src.txt',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'package.json',
      'vercel.json',
      'tsconfig.json',
      '.npmrc',
    ]) {
      mkdirSync(join(cwd, dirname(file)), { recursive: true });
      writeFileSync(join(cwd, file), 'changed\n');
      commit(cwd, file);
      expect(ignoreStatus(cwd)).toBe(1);
      writeFileSync(join(cwd, 'README.md'), `${file}\n`);
      commit(cwd, `docs after ${file}`);
      expect(ignoreStatus(cwd)).toBe(0);
    }
  });

  it('builds when the app directory is missing', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'app-ignore-missing-'));
    dirs.push(cwd);
    git(cwd, ['init']);
    git(cwd, ['config', 'user.email', 'dev@onsocial.id']);
    git(cwd, ['config', 'user.name', 'OnSocial']);
    git(cwd, ['config', 'commit.gpgsign', 'false']);
    git(cwd, ['config', 'core.hooksPath', '/dev/null']);
    writeFileSync(join(cwd, 'README.md'), 'docs\n');
    commit(cwd, 'init');
    writeFileSync(join(cwd, 'README.md'), 'again\n');
    commit(cwd, 'docs');
    expect(ignoreStatus(cwd)).toBe(1);
  });

  it('skips a non-app commit when .git is missing', async () => {
    const cwd = initRepo();
    writeFileSync(join(cwd, 'README.md'), 'docs\n');
    commit(cwd, 'docs');
    dropGit(cwd);

    const github = await listenGithubCommit(['README.md']);
    try {
      const env = nongitEnv(github.api);
      expect(ignoreStatus(cwd, env)).toBe(0);
      expect(ignoreStatus(join(cwd, 'packages/onsocial-app'), env)).toBe(0);
    } finally {
      github.close();
    }
  });

  it('builds an app commit when .git is missing', async () => {
    const cwd = initRepo();
    writeFileSync(join(cwd, 'packages/onsocial-app/src.txt'), 'changed\n');
    commit(cwd, 'app');
    dropGit(cwd);

    const github = await listenGithubCommit(['packages/onsocial-app/src.txt']);
    try {
      expect(ignoreStatus(cwd, nongitEnv(github.api))).toBe(1);
    } finally {
      github.close();
    }
  });

  it('builds when .git is missing and the commit cannot be compared', () => {
    const cwd = initRepo();
    writeFileSync(join(cwd, 'README.md'), 'docs\n');
    commit(cwd, 'docs');
    dropGit(cwd);
    expect(ignoreStatus(cwd)).toBe(1);
  });

  it('skips a preview even when app files changed', async () => {
    const cwd = initRepo();
    writeFileSync(join(cwd, 'packages/onsocial-app/src.txt'), 'changed\n');
    commit(cwd, 'app');
    expect(ignoreStatus(cwd, { VERCEL_ENV: 'preview' })).toBe(0);

    dropGit(cwd);
    const github = await listenGithubCommit(['packages/onsocial-app/src.txt']);
    try {
      expect(
        ignoreStatus(cwd, { ...nongitEnv(github.api), VERCEL_ENV: 'preview' })
      ).toBe(0);
    } finally {
      github.close();
    }
  });

  it('keeps the production result from the file comparison', async () => {
    const cwd = initRepo();
    writeFileSync(join(cwd, 'packages/onsocial-app/src.txt'), 'changed\n');
    commit(cwd, 'app');
    expect(ignoreStatus(cwd, { VERCEL_ENV: 'production' })).toBe(1);

    writeFileSync(join(cwd, 'README.md'), 'docs\n');
    commit(cwd, 'docs');
    expect(ignoreStatus(cwd, { VERCEL_ENV: 'production' })).toBe(0);

    dropGit(cwd);
    const github = await listenGithubCommit(['README.md']);
    try {
      expect(
        ignoreStatus(cwd, {
          ...nongitEnv(github.api),
          VERCEL_ENV: 'production',
        })
      ).toBe(0);
    } finally {
      github.close();
    }

    const appGithub = await listenGithubCommit([
      'packages/onsocial-app/src.txt',
    ]);
    try {
      expect(
        ignoreStatus(cwd, {
          ...nongitEnv(appGithub.api),
          VERCEL_ENV: 'production',
        })
      ).toBe(1);
    } finally {
      appGithub.close();
    }
  });
});
