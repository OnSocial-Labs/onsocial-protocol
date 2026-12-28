/** @vitest-environment jsdom */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  OS_CHROME_HOST_FLAGS,
  OS_CHROME_HTML_FLAGS,
  OS_CHROME_ROOT_FLAGS,
  osChromeStateScript,
} from '@/lib/os-chrome-state';

type Flag = readonly [flag: string, selector: string];

const SRC = join(__dirname, '..');

function stylesheets(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return stylesheets(path);
    return entry.name.endsWith('.css') ? [path] : [];
  });
}

/** Split on `separator` outside brackets and parentheses. */
function splitTop(text: string, separator: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of text) {
    if (char === '(' || char === '[') depth += 1;
    if (char === ')' || char === ']') depth -= 1;
    if (depth === 0 && separator.test(char)) {
      if (current.trim()) parts.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/** Every `host flag` pair the stylesheets read. */
function cssReads(): Map<string, Set<string>> {
  const reads = new Map<string, Set<string>>();
  for (const file of stylesheets(SRC)) {
    const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    if (!css.includes('data-os-chrome~=')) continue;
    for (const [, prelude] of css.matchAll(/([^{};]+)\{/g)) {
      if (!prelude!.includes('data-os-chrome~=')) continue;
      for (const selector of splitTop(prelude!, /,/)) {
        for (const compound of splitTop(selector, /[\s>+~]/)) {
          const flags = [...compound.matchAll(/data-os-chrome~='([^']+)'/g)];
          if (flags.length === 0) continue;
          const head = compound.replace(/:not\([^)]*\)/g, '');
          const hosts = [...head.matchAll(/\.([\w-]+)/g)]
            .map((m) => m[1]!)
            .filter((name) => name in OS_CHROME_HOST_FLAGS);
          const root = /^(html|body)\b/.exec(head)?.[1];
          if (root) hosts.push(root);
          if (hosts.length === 0) {
            throw new Error(`No chrome host for ${compound} in ${file}`);
          }
          for (const host of hosts) {
            const set = reads.get(host) ?? new Set<string>();
            for (const flag of flags) set.add(flag[1]!);
            reads.set(host, set);
          }
        }
      }
    }
  }
  return reads;
}

type Compound = {
  classes: string[];
  attrs: [string, string][];
  nots: string[];
};

function parseCompound(text: string): Compound {
  const compound: Compound = { classes: [], attrs: [], nots: [] };
  const token =
    /\.([\w-]+)|\[([\w-]+)(?:\*?='([^']*)')?\]|:not\(([^)]*)\)|:empty/y;
  let at = 0;
  while (at < text.length) {
    token.lastIndex = at;
    const match = token.exec(text);
    if (!match) throw new Error(`Unsupported chrome selector: ${text}`);
    if (match[1]) compound.classes.push(match[1]);
    else if (match[2]) compound.attrs.push([match[2], match[3] ?? 'on']);
    else if (match[4]) compound.nots.push(match[4]);
    else throw new Error(`Unsupported chrome selector: ${text}`);
    at = token.lastIndex;
  }
  return compound;
}

/** Each `:is()` choice becomes its own selector. */
function expand(selector: string): string[] {
  const choice = /:is\(([^)]*)\)/.exec(selector);
  if (!choice) return [selector];
  return choice[1]!
    .split(',')
    .flatMap((option) => expand(selector.replace(choice[0], option.trim())));
}

function build(compound: Compound): HTMLElement {
  const el = document.createElement('div');
  el.classList.add(...compound.classes);
  for (const [name, value] of compound.attrs) el.setAttribute(name, value);
  if (compound.nots.includes(':empty')) el.append(document.createElement('i'));
  return el;
}

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

function hasFlag(el: Element, flag: string): boolean {
  return (el.getAttribute('data-os-chrome') ?? '').split(' ').includes(flag);
}

async function expectFollows(hostName: string | null, [flag, raw]: Flag) {
  const scope = raw.slice(0, 2);
  const scoped = scope === '> ' || scope === '@ ';
  if (scope === '@ ') expect(hostName).toBe('os-app-screen');

  for (const selector of expand(scoped ? raw.slice(2) : raw)) {
    const label = `${hostName ?? 'body'} ${flag}: ${selector}`;
    document.body.innerHTML = '';
    let host: HTMLElement = document.body;
    let parent: HTMLElement = document.body;
    if (hostName) {
      host = document.createElement('div');
      host.className = hostName;
      document.body.append(host);
      parent = host;
      if (scope === '@ ') {
        parent = document.createElement('div');
        parent.className = 'os-app-screen-column';
        host.append(parent);
      }
    }
    await flush();
    expect(hasFlag(host, flag), label).toBe(false);

    const compounds = splitTop(selector, /\s/).map(parseCompound);
    const nodes = compounds.map(build);
    nodes.slice(1).forEach((node, i) => nodes[i]!.append(node));
    parent.append(nodes[0]!);
    await flush();
    expect(nodes.at(-1)!.matches(selector), label).toBe(true);
    expect(hasFlag(host, flag), `${label} after insert`).toBe(true);

    const toggles = async (
      what: string,
      off: () => void,
      on: () => void
    ): Promise<void> => {
      off();
      await flush();
      expect(hasFlag(host, flag), `${label} without ${what}`).toBe(false);
      on();
      await flush();
      expect(hasFlag(host, flag), `${label} with ${what} back`).toBe(true);
    };

    for (const [i, compound] of compounds.entries()) {
      const node = nodes[i]!;
      for (const name of compound.classes) {
        await toggles(
          `.${name}`,
          () => node.classList.remove(name),
          () => node.classList.add(name)
        );
      }
      for (const [name, value] of compound.attrs) {
        await toggles(
          `[${name}]`,
          () => node.removeAttribute(name),
          () => node.setAttribute(name, value)
        );
      }
      for (const not of compound.nots) {
        if (not === ':empty') {
          const child = node.firstChild!;
          await toggles(
            'content',
            () => child.remove(),
            () => node.append(child)
          );
          continue;
        }
        const ancestor = /^(.*) \*$/.exec(not)?.[1];
        if (ancestor) {
          const [name, value] = parseCompound(ancestor).attrs[0]!;
          const wrap = document.createElement('div');
          parent.insertBefore(wrap, nodes[0]!);
          wrap.append(nodes[0]!);
          await flush();
          await toggles(
            `outside ${ancestor}`,
            () => wrap.setAttribute(name, value),
            () => wrap.removeAttribute(name)
          );
          parent.insertBefore(nodes[0]!, wrap);
          wrap.remove();
          await flush();
          continue;
        }
        const negated = parseCompound(not);
        for (const name of negated.classes) {
          await toggles(
            `no .${name}`,
            () => node.classList.add(name),
            () => node.classList.remove(name)
          );
        }
        for (const [name, value] of negated.attrs) {
          const before = node.getAttribute(name);
          await toggles(
            `no [${name}='${value}']`,
            () => node.setAttribute(name, value),
            () =>
              before === null
                ? node.removeAttribute(name)
                : node.setAttribute(name, before)
          );
        }
      }
    }

    if (hostName) {
      host.classList.remove(hostName);
      await flush();
      host.removeAttribute('data-os-chrome');
      host.classList.add(hostName);
      await flush();
      expect(hasFlag(host, flag), `${label} after host class`).toBe(true);
    }

    nodes[0]!.remove();
    await flush();
    expect(hasFlag(host, flag), `${label} after removal`).toBe(false);
  }
}

beforeAll(() => {
  new Function(osChromeStateScript)();
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('chrome state flags', () => {
  const reads = cssReads();
  const defined = new Map<string, readonly Flag[]>([
    ['body', OS_CHROME_ROOT_FLAGS],
    [
      'html',
      OS_CHROME_ROOT_FLAGS.filter(([flag]) =>
        OS_CHROME_HTML_FLAGS.includes(flag)
      ),
    ],
    ...Object.entries(OS_CHROME_HOST_FLAGS),
  ]);

  it('writes every flag on the host whose styles read it', () => {
    expect(reads.size).toBeGreaterThan(0);
    for (const [host, flags] of reads) {
      const written = new Set(defined.get(host)?.map(([flag]) => flag));
      for (const flag of flags) {
        expect(written.has(flag), `${host} ${flag}`).toBe(true);
      }
    }
  });

  it('writes only flags that styles read', () => {
    for (const [host, flags] of defined) {
      const names = flags.map(([flag]) => flag);
      expect(new Set(names).size, host).toBe(names.length);
      const used = new Set(reads.get(host));
      if (host === 'body') {
        for (const flag of OS_CHROME_HTML_FLAGS) used.add(flag);
      }
      for (const flag of names) {
        expect(used.has(flag), `${host} ${flag}`).toBe(true);
      }
    }
  });

  it.each(OS_CHROME_ROOT_FLAGS.map((flag) => [flag[0], flag] as const))(
    'keeps page flag %s in step with the DOM',
    async (_, flag) => {
      await expectFollows(null, flag);
    }
  );

  it.each(
    Object.entries(OS_CHROME_HOST_FLAGS).flatMap(([host, flags]) =>
      flags.map((flag) => [`${host} ${flag[0]}`, host, flag] as const)
    )
  )('keeps %s in step with the DOM', async (_, host, flag) => {
    await expectFollows(host, flag);
  });
});
