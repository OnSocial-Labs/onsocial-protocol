'use client';

import {
  PortfolioBookMark,
  usePortfolioBookMark,
} from '@/components/portfolio/portfolio-book-mark';
import {
  PortfolioSongMarkButton,
  usePortfolioSongMark,
} from '@/components/portfolio/portfolio-song-mark';

function DockMarkSeat() {
  return <span className="portfolio-dock-mark-seat" aria-hidden />;
}

/** Play and book, on the launcher line, to the right of the pill. */
export function PortfolioDockMarks() {
  const song = usePortfolioSongMark();
  const book = usePortfolioBookMark();
  if (!song && !book) return null;

  return (
    <div className="portfolio-dock-marks">
      {song?.status === 'ready' ? (
        <PortfolioSongMarkButton title={song.title} onPlay={song.play} />
      ) : song?.status === 'reserved' ? (
        <DockMarkSeat />
      ) : null}
      {book?.status === 'ready' ? (
        <PortfolioBookMark book={book.book} />
      ) : book?.status === 'reserved' ? (
        <DockMarkSeat />
      ) : null}
    </div>
  );
}
