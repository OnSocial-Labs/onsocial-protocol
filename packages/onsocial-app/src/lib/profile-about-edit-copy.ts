import {
  PROFILE_ABOUT_PHOTOS_MAX,
  type ProfileAboutPhotoDraft,
} from '@/lib/profile-about-photos';

/** Film stills after print — max two. */
const ABOUT_FILM_STILLS_MAX = PROFILE_ABOUT_PHOTOS_MAX - 1;

/** Edit About studio — optional film / print-only guidance (live layout unchanged). */

export const PROFILE_ABOUT_EDIT_LEAD_FILM_HINT =
  'Add a film still to show lead on your About page.';

export const PROFILE_ABOUT_EDIT_PRINT_ONLY_NOTE =
  'Print alone works. Add a film still for the gallery row or lead.';

export function profileAboutEditPrintOnlyNote(opts: {
  hasPrint: boolean;
  hasFilm: boolean;
}): string | null {
  if (!opts.hasPrint || opts.hasFilm) return null;
  return PROFILE_ABOUT_EDIT_PRINT_ONLY_NOTE;
}

export type ProfileAboutEditFilmRow =
  | { kind: 'none' }
  /** Print, no film — one add cell (live has no row yet). */
  | { kind: 'add-first' }
  /** Filled stills only; same count as live `portfolio-about-film`. */
  | {
      kind: 'row';
      stills: Array<{ still: ProfileAboutPhotoDraft; filmIndex: number }>;
      showAddAnother: boolean;
    };

export function resolveProfileAboutEditFilmRow(opts: {
  hasPrint: boolean;
  film: ProfileAboutPhotoDraft[];
  photoCount: number;
}): ProfileAboutEditFilmRow {
  if (!opts.hasPrint) return { kind: 'none' };
  if (opts.film.length === 0) return { kind: 'add-first' };
  const showAddAnother =
    opts.photoCount < PROFILE_ABOUT_PHOTOS_MAX &&
    opts.film.length < ABOUT_FILM_STILLS_MAX;
  return {
    kind: 'row',
    stills: opts.film.map((still, filmIndex) => ({ still, filmIndex })),
    showAddAnother,
  };
}