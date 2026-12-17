import { execFileSync } from 'node:child_process';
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

function git(cwd: string, args: string[]) {
  execFileSync('git', args, { cwd, stdio: 'pipe' });
}

function commit(cwd: string, message: string) {
  git(cwd, ['add', '-A']);
  git(cwd, ['commit', '-m', message]);
}

function ignoreStatus(cwd: string): number {
  try {
    execFileSync('sh', [script], { cwd, stdio: 'pipe' });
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
});
