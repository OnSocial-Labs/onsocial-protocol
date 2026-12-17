import { describe, expect, it } from 'vitest';
import {
  PROFILE_ABOUT_EDIT_PRINT_ONLY_NOTE,
  profileAboutEditPrintOnlyNote,
  resolveProfileAboutEditFilmRow,
} from './profile-about-edit-copy';
import type { ProfileAboutPhotoDraft } from '@/lib/profile-about-photos';

const still = (id: string): ProfileAboutPhotoDraft => ({
  ref: id,
  url: `https://example.com/${id}.jpg`,
});

describe('profileAboutEditPrintOnlyNote', () => {
  it('shows when there is print but no film', () => {
    expect(
      profileAboutEditPrintOnlyNote({ hasPrint: true, hasFilm: false })
    ).toBe(PROFILE_ABOUT_EDIT_PRINT_ONLY_NOTE);
  });

  it('hides without print or when film exists', () => {
    expect(
      profileAboutEditPrintOnlyNote({ hasPrint: false, hasFilm: false })
    ).toBeNull();
    expect(
      profileAboutEditPrintOnlyNote({ hasPrint: true, hasFilm: true })
    ).toBeNull();
  });
});

describe('resolveProfileAboutEditFilmRow', () => {
  it('hides the film row until there is a print', () => {
    expect(
      resolveProfileAboutEditFilmRow({
        hasPrint: false,
        film: [],
        photoCount: 0,
      })
    ).toEqual({ kind: 'none' });
  });

  it('uses one add cell when print exists but no film yet', () => {
    expect(
      resolveProfileAboutEditFilmRow({
        hasPrint: true,
        film: [],
        photoCount: 1,
      })
    ).toEqual({ kind: 'add-first' });
  });

  it('lists only filled stills when film exists — no phantom second cell', () => {
    const row = resolveProfileAboutEditFilmRow({
      hasPrint: true,
      film: [still('film-1')],
      photoCount: 2,
    });
    expect(row).toMatchObject({
      kind: 'row',
      showAddAnother: true,
    });
    if (row.kind !== 'row') return;
    expect(row.stills).toHaveLength(1);
    expect(row.stills[0]?.filmIndex).toBe(0);
  });

  it('hides add another at max film stills', () => {
    const row = resolveProfileAboutEditFilmRow({
      hasPrint: true,
      film: [still('a'), still('b')],
      photoCount: 3,
    });
    expect(row).toMatchObject({ kind: 'row', showAddAnother: false });
    if (row.kind !== 'row') return;
    expect(row.stills).toHaveLength(2);
  });
});