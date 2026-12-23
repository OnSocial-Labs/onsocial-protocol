'use client';

import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
} from 'react';
import {
  Divider,
  OsFieldRemove,
  PauseFillIcon,
  PlayFillIcon,
  osFieldBorderedClassName,
} from '@onsocial/ui';
import { useCollectiblesNowPlayingOptional } from '@/contexts/collectibles-now-playing-context';
import { OsChipAction } from '@/lib/os-chip-action';
import {
  DROP_LYRICS_MAX_CHARS,
  trackTitleFromFile,
} from '@/features/scarces/drop-audio';
import { nextDockHoldForPreview } from '@/features/scarces/drop-preview-dock';
import { reorderByInsert } from '@/features/scarces/drop-track-order';
import { parseSyncedLyrics } from '@/features/scarces/track-lyrics';

interface DropTrackPreviewListProps {
  files: File[];
  /** Parallel to `files` — optional lyrics draft per track. */
  lyrics?: string[];
  disabled?: boolean;
  /** When true (album), rows can be dragged to set play order. */
  sortable?: boolean;
  /** List label. Defaults to the album track list. */
  ariaLabel?: string;
  onRemove: (index: number) => void;
  onReorder?: (files: File[], lyrics: string[]) => void;
  onLyricsChange?: (index: number, lyrics: string) => void;
}

function fileKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function lyricsAt(lyrics: string[] | undefined, index: number): string {
  return lyrics?.[index] ?? '';
}

/**
 * Local-file track list for Music create — preview play/pause, remove,
 * optional lyrics, and (for albums) drag the title to set play order.
 *
 * Visual top→bottom order is `files` / `trackFiles`. That same array order
 * is what `uploadMany` pins into `extra.playable`.
 */
export function DropTrackPreviewList({
  files,
  lyrics,
  disabled = false,
  sortable = false,
  ariaLabel = 'Tracks',
  onRemove,
  onReorder,
  onLyricsChange,
}: DropTrackPreviewListProps) {
  const listRef = useRef<HTMLUListElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const nowPlaying = useCollectiblesNowPlayingOptional();
  const dockRef = useRef(nowPlaying);
  const holdingDockRef = useRef(false);
  useEffect(() => {
    dockRef.current = nowPlaying;
  });
  const urlsRef = useRef<Map<string, string>>(new Map());
  const dragFromRef = useRef<number | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  /** Gap to insert into while dragging (0…files.length), or null. */
  const [insertAt, setInsertAt] = useState<number | null>(null);
  /** Keyed by file so an open editor stays on its track through remove / reorder. */
  const [lyricsOpen, setLyricsOpen] = useState<ReadonlySet<File>>(
    () => new Set()
  );
  const lyricsIdBase = useId();
  const canSort = sortable && files.length > 1 && Boolean(onReorder);

  // Blob URLs keyed by file identity — survive reorder without remounting.
  useEffect(() => {
    const map = urlsRef.current;
    const live = new Set(files.map(fileKey));
    for (const [key, url] of map) {
      if (!live.has(key)) {
        URL.revokeObjectURL(url);
        map.delete(key);
      }
    }
    for (const file of files) {
      const key = fileKey(file);
      if (!map.has(key)) {
        map.set(key, URL.createObjectURL(file));
      }
    }
  }, [files]);

  function syncDock(previewPlaying: boolean) {
    const dock = dockRef.current;
    const next = nextDockHoldForPreview({
      dockPlaying: Boolean(dock?.playing),
      holdingDock: holdingDockRef.current,
      previewPlaying,
    });
    if (next.pauseDock) dock?.pause();
    if (next.resumeDock) void dock?.toggle();
    holdingDockRef.current = next.holdingDock;
  }

  useEffect(() => {
    const audio = audioRef.current;
    const urls = urlsRef.current;
    return () => {
      if (audio) {
        audio.pause();
        audio.removeAttribute('src');
        while (audio.firstChild) audio.removeChild(audio.firstChild);
        audio.load();
      }
      syncDock(false);
      for (const url of urls.values()) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  async function toggle(index: number) {
    const audio = audioRef.current;
    const file = files[index];
    if (!audio || !file || disabled) return;
    const key = fileKey(file);
    const url = urlsRef.current.get(key);
    if (!url) return;

    if (playingKey === key && !audio.paused) {
      audio.pause();
      setPlayingKey(null);
      syncDock(false);
      return;
    }

    try {
      if (playingKey !== key) {
        audio.pause();
        while (audio.firstChild) {
          audio.removeChild(audio.firstChild);
        }
        audio.removeAttribute('src');
        const source = document.createElement('source');
        source.src = url;
        if (file.type) source.type = file.type;
        audio.appendChild(source);
        audio.load();
      }
      syncDock(true);
      setPlayingKey(key);
      await audio.play();
    } catch {
      setPlayingKey(null);
      if (holdingDockRef.current) {
        holdingDockRef.current = false;
        void dockRef.current?.toggle();
      }
    }
  }

  function finishDragVisual() {
    setDragFrom(null);
    setInsertAt(null);
  }

  function clearDragFromRef() {
    // Spec: drop fires before dragend. Some engines reverse that — keep the
    // index alive for one turn so onListDrop can still read it.
    queueMicrotask(() => {
      dragFromRef.current = null;
    });
  }

  function allowListDrop(event: ReactDragEvent) {
    if (!canSort || disabled || dragFromRef.current == null) return false;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    return true;
  }

  function gapFromPointer(clientY: number): number {
    const list = listRef.current;
    if (!list) return 0;
    const rows = list.querySelectorAll<HTMLElement>('[data-track-row]');
    for (let i = 0; i < rows.length; i++) {
      const rect = rows[i]!.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) return i;
    }
    return rows.length;
  }

  function onTitleDragStart(index: number, event: ReactDragEvent) {
    if (!canSort || disabled) {
      event.preventDefault();
      return;
    }
    dragFromRef.current = index;
    setDragFrom(index);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(index));
    // Keep the move cursor (avoid the red “not allowed” glyph).
    event.dataTransfer.dropEffect = 'move';
  }

  function onTitleDragEnd() {
    finishDragVisual();
    clearDragFromRef();
  }

  function onListDragOver(event: ReactDragEvent) {
    if (!allowListDrop(event)) return;
    const from = dragFromRef.current;
    if (from == null) return;
    const gap = gapFromPointer(event.clientY);
    // Hide the line when it wouldn’t change order.
    const noop = gap === from || gap === from + 1;
    setInsertAt(noop ? null : gap);
  }

  function onListDrop(event: ReactDragEvent) {
    if (!canSort || disabled || !onReorder) return;
    event.preventDefault();
    const raw = event.dataTransfer.getData('text/plain');
    const fromData = raw === '' ? Number.NaN : Number(raw);
    const from =
      dragFromRef.current ?? (Number.isSafeInteger(fromData) ? fromData : null);
    const gap = insertAt ?? gapFromPointer(event.clientY);
    finishDragVisual();
    dragFromRef.current = null;
    if (from == null || from < 0 || from >= files.length) return;
    const nextFiles = reorderByInsert(files, from, gap);
    if (nextFiles === files) return;
    const currentLyrics = files.map((_, i) => lyricsAt(lyrics, i));
    const nextLyrics = reorderByInsert(currentLyrics, from, gap);
    onReorder(nextFiles, nextLyrics);
  }

  function toggleLyricsEditor(file: File) {
    setLyricsOpen((prev) => {
      const next = new Set(prev);
      if (next.has(file)) next.delete(file);
      else next.add(file);
      return next;
    });
  }

  const showLineAt = dragFrom != null ? insertAt : null;

  return (
    <>
      <ul
        ref={listRef}
        className={`drop-track-list${dragFrom != null ? ' is-reordering' : ''}`}
        aria-label={ariaLabel}
        onDragEnter={allowListDrop}
        onDragOver={onListDragOver}
        onDrop={onListDrop}
        onDragLeave={(event) => {
          // Leaving the list entirely — clear the insert line.
          const next = event.relatedTarget;
          if (next instanceof Node && listRef.current?.contains(next)) {
            return;
          }
          setInsertAt(null);
        }}
      >
        {files.map((file, index) => {
          const key = fileKey(file);
          const playing = playingKey === key;
          const title = trackTitleFromFile(file);
          const isDragging = dragFrom === index;
          const draft = lyricsAt(lyrics, index);
          const hasLyrics = Boolean(draft.trim());
          const editorOpen = lyricsOpen.has(file);
          const editorId = `${lyricsIdBase}-${index}`;
          return (
            <Fragment key={key}>
              {showLineAt === index ? (
                <li className="drop-track-insert-slot" aria-hidden>
                  <Divider variant="detail" />
                </li>
              ) : null}
              <li
                data-track-row
                className={`drop-track-list-row${isDragging ? ' is-dragging' : ''}${
                  editorOpen ? ' is-lyrics-open' : ''
                }`}
              >
                <div className="drop-track-list-main">
                  <button
                    type="button"
                    className={`drop-track-list-play${playing ? ' is-playing' : ''}`}
                    disabled={disabled}
                    aria-label={playing ? `Pause ${title}` : `Preview ${title}`}
                    onClick={() => {
                      void toggle(index);
                    }}
                  >
                    <span className="drop-track-list-icon" aria-hidden>
                      {playing ? (
                        <PauseFillIcon className="drop-track-list-play-icon drop-track-list-play-icon--pause" />
                      ) : (
                        <PlayFillIcon className="drop-track-list-play-icon drop-track-list-play-icon--play" />
                      )}
                    </span>
                  </button>
                  <span
                    className={`drop-track-list-title${canSort ? ' is-sortable' : ''}`}
                    {...(canSort && !disabled
                      ? {
                          draggable: true,
                          role: 'button',
                          tabIndex: 0,
                          title: 'Drag to reorder',
                          'aria-label': `Drag to reorder ${title}`,
                          onDragStart: (event: ReactDragEvent) =>
                            onTitleDragStart(index, event),
                          onDragEnd: onTitleDragEnd,
                        }
                      : {})}
                  >
                    {index + 1}. {title}
                  </span>
                  {onLyricsChange ? (
                    <OsChipAction
                      className="drop-track-lyrics-toggle"
                      disabled={disabled}
                      active={editorOpen}
                      aria-expanded={editorOpen}
                      aria-controls={editorId}
                      onClick={() => toggleLyricsEditor(file)}
                    >
                      {hasLyrics ? 'Lyrics' : 'Add lyrics'}
                    </OsChipAction>
                  ) : null}
                  <OsFieldRemove
                    variant="danger"
                    ready={!disabled}
                    disabled={disabled}
                    aria-label={`Remove ${title}`}
                    onClick={() => onRemove(index)}
                  />
                </div>
                {onLyricsChange && editorOpen ? (
                  <div id={editorId} className="drop-track-lyrics-editor">
                    <label className="sr-only" htmlFor={`${editorId}-input`}>
                      Lyrics for {title}
                    </label>
                    <textarea
                      id={`${editorId}-input`}
                      className={`${osFieldBorderedClassName} drop-track-lyrics-input`}
                      rows={5}
                      maxLength={DROP_LYRICS_MAX_CHARS}
                      disabled={disabled}
                      placeholder="Lyrics, or timed: [00:12] First line"
                      value={draft}
                      onChange={(event) =>
                        onLyricsChange(index, event.target.value)
                      }
                    />
                    <p className="drop-track-lyrics-meta">
                      {parseSyncedLyrics(draft) ? 'Timed · ' : ''}
                      {draft.length.toLocaleString()} /{' '}
                      {DROP_LYRICS_MAX_CHARS.toLocaleString()}
                    </p>
                  </div>
                ) : null}
              </li>
            </Fragment>
          );
        })}
        {showLineAt === files.length ? (
          <li className="drop-track-insert-slot" aria-hidden>
            <Divider variant="detail" />
          </li>
        ) : null}
      </ul>
      <audio
        ref={audioRef}
        className="drop-track-preview-audio"
        data-os-dock-borrow="preview"
        preload="auto"
        playsInline
        onEnded={() => {
          setPlayingKey(null);
          syncDock(false);
        }}
      />
    </>
  );
}
