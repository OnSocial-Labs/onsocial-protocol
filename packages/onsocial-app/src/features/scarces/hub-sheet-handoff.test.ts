import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const scarcesDir = dirname(fileURLToPath(import.meta.url));

describe('hub drawer handoff wiring', () => {
  it('keeps facts mounted and opens the next drawer in the same turn', () => {
    const panel = readFileSync(join(scarcesDir, 'app-page-panel.tsx'), 'utf8');
    const facts = readFileSync(join(scarcesDir, 'hub-info-sheets.tsx'), 'utf8');
    const settings = readFileSync(
      join(scarcesDir, 'hub-settings-sheet.tsx'),
      'utf8'
    );

    expect(panel).toContain('open={factsOpen}');
    expect(panel).not.toContain('factsOpen ? (');
    expect(panel).toContain('replaceSheet()');
    expect(panel).not.toContain('hubSettingsHandoffIsReplace');
    expect(panel).not.toContain('setSheetHandoff');
    expect(panel).not.toContain('SheetHandoffProvider');
    expect(panel).not.toContain('pendingManageSheet');
    expect(panel).not.toContain('HubPeopleSheet');
    expect(settings).not.toContain('showPeople');
    expect(settings).not.toContain('label="People"');
    expect(facts).toContain('if (open) setClosing(false)');
    expect(facts).toContain('UserPlusFillIcon');
    expect(facts).toContain('HubAddRosterSheet');
  });

  it('keeps Access & sales as a hug drawer like transfer / request', () => {
    const manage = readFileSync(
      join(scarcesDir, 'hub-manage-sheets.tsx'),
      'utf8'
    );
    const accessStart = manage.indexOf('export function HubAccessSheet');
    const accessEnd = manage.indexOf('export function HubTransferSheet');
    expect(accessStart).toBeGreaterThan(-1);
    expect(accessEnd).toBeGreaterThan(accessStart);
    const access = manage.slice(accessStart, accessEnd);
    expect(access).toContain('OsHugSheet');
    expect(access).toContain('hub-manage-sheet-panel--hug');
    expect(access).toContain('os-sheet-cap-short');
    expect(access).toContain('Propose settings');
    expect(access).toContain('hub-manage-form');
    expect(access).not.toContain('HubManageSheetChrome');
    expect(access).not.toContain('footer={');
  });

  it('keeps Transfer CTA in the hug form body', () => {
    const manage = readFileSync(
      join(scarcesDir, 'hub-manage-sheets.tsx'),
      'utf8'
    );
    const transferStart = manage.indexOf('export function HubTransferSheet');
    expect(transferStart).toBeGreaterThan(-1);
    const transfer = manage.slice(transferStart);
    expect(transfer).toContain('OsHugSheet');
    expect(transfer).toContain('hub-manage-form');
    expect(transfer).toContain('Propose transfer');
    expect(transfer).not.toContain('OsSheetFooter');
    expect(transfer).not.toContain('footer={');
  });
});
