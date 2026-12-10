import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  canConfigureGuild,
  canOpenGuildSettings,
  guildSettingsActions,
} from '@/features/guilds/guild-settings-actions';

const here = dirname(fileURLToPath(import.meta.url));

describe('guildSettingsActions', () => {
  it('lists proposals first, then the tools an owner or admin can finish', () => {
    expect(
      guildSettingsActions({ isOwner: true, isAdmin: false }).map(
        (row) => row.id
      )
    ).toEqual(['proposals', 'edit', 'rooms', 'storage']);
    expect(
      guildSettingsActions({
        isOwner: true,
        isAdmin: false,
        canReviewRequests: true,
      }).map((row) => row.id)
    ).toEqual(['requests', 'proposals', 'edit', 'rooms', 'storage']);
    expect(
      guildSettingsActions({
        isOwner: false,
        isAdmin: true,
        isMember: true,
      }).map((row) => row.label)
    ).toEqual(['Proposals', 'Edit guild', 'Rooms', 'Guild storage']);
  });

  it('shows members proposals only on member-led guilds', () => {
    expect(
      guildSettingsActions({
        isOwner: false,
        isAdmin: false,
        isMember: true,
        memberDriven: true,
      }).map((row) => row.id)
    ).toEqual(['proposals']);
    expect(
      canOpenGuildSettings({
        isOwner: false,
        isAdmin: false,
        isMember: true,
        memberDriven: true,
      })
    ).toBe(true);
    expect(
      guildSettingsActions({
        isOwner: false,
        isAdmin: false,
        isMember: true,
        memberDriven: false,
      })
    ).toEqual([]);
    expect(
      canOpenGuildSettings({
        isOwner: false,
        isAdmin: false,
        isMember: true,
        memberDriven: false,
      })
    ).toBe(false);
    expect(canConfigureGuild({ isOwner: false, isAdmin: false })).toBe(false);
  });

  it('keeps proposals for owners on owner-led guilds', () => {
    expect(
      guildSettingsActions({
        isOwner: true,
        isAdmin: false,
        isMember: true,
        memberDriven: false,
      }).map((row) => row.id)
    ).toEqual(['proposals', 'edit', 'rooms', 'storage']);
  });

  it('lets a reviewer open requests without the rest of settings', () => {
    expect(
      guildSettingsActions({
        isOwner: false,
        isAdmin: false,
        isMember: false,
        canReviewRequests: true,
      }).map((row) => row.id)
    ).toEqual(['requests']);
    expect(
      canOpenGuildSettings({
        isOwner: false,
        isAdmin: false,
        canReviewRequests: true,
      })
    ).toBe(true);
  });

  it('passes memberDriven into the guild page settings viewer', () => {
    const panel = readFileSync(join(here, 'live-guild-panel.tsx'), 'utf8');
    expect(panel).toContain('memberDriven: Boolean(config?.memberDriven)');
    expect(panel).toContain('canOpenGuildSettings(settingsViewer)');
  });

  it('hides the drawer from guests', () => {
    expect(guildSettingsActions({ isOwner: false, isAdmin: false })).toEqual(
      []
    );
    expect(
      guildSettingsActions({
        isOwner: false,
        isAdmin: false,
        isMember: false,
      })
    ).toEqual([]);
    expect(guildSettingsActions(null)).toEqual([]);
    expect(canOpenGuildSettings(null)).toBe(false);
    expect(canConfigureGuild({ isOwner: false, isAdmin: false })).toBe(false);
    expect(canConfigureGuild({ isOwner: true, isAdmin: false })).toBe(true);
    expect(canOpenGuildSettings({ isOwner: true, isAdmin: false })).toBe(true);
  });
});
