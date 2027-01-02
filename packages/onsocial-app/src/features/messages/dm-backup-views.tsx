'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  OsField,
  OsGestureSheet,
  OsSheetAction,
  OsSheetActions,
  OsSheetFooter,
  OsSurfaceRow,
  OsSurfaceRowList,
  osFieldBorderedClassName,
} from '@onsocial/ui';
import { ListLoadError } from '@/components/panels/list-load-error';
import { useDmQrScan } from '@/features/messages/use-dm-qr-scan';
import { markSheetInitialField } from '@/lib/hold-drawer-still';
import { SHEET_Z } from '@/lib/sheet-z';
import {
  DM_BACKUP_COVERS_COPY,
  DM_BACKUP_WALLET_COPY,
} from '@/features/messages/dm-device-gate';

export function formatQrCountdown(exp: number, now: number): string {
  const left = Math.max(0, exp - now);
  const total = Math.ceil(left / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

export function pickConfirmSlots(
  random: () => number = Math.random,
  count = 12
): number[] {
  const slots = new Set<number>();
  while (slots.size < 3) {
    slots.add(Math.floor(random() * count));
  }
  return [...slots].sort((a, b) => a - b);
}

export function DmBackupSection({
  configured,
  onSetup,
  onShowWords,
  onTransfer,
  onReceive,
}: {
  configured: boolean;
  onSetup: () => void;
  onShowWords: () => void;
  onTransfer: () => void;
  onReceive: () => void;
}) {
  return (
    <section className="messages-backup" aria-label="Backup and restore">
      <p className="messages-backup-title">Backup & Restore</p>
      <p className="messages-register-note">
        {configured
          ? 'History backup is on this account.'
          : 'No encrypted history backup yet.'}
      </p>
      <OsSurfaceRowList aria-label="Backup actions">
        <OsSurfaceRow
          label={configured ? 'Change backup method' : 'Set up backup'}
          description="Passkey or 12 recovery words"
          onClick={onSetup}
        />
        <OsSurfaceRow
          label="Show recovery words"
          description="Unlock the passkey again before the words appear"
          onClick={onShowWords}
        />
        <OsSurfaceRow
          label="Transfer history via QR"
          description="Send five minutes of history to a new device"
          onClick={onTransfer}
        />
        <OsSurfaceRow
          label="Receive on this device"
          description="Show a code another device can scan"
          onClick={onReceive}
        />
      </OsSurfaceRowList>
    </section>
  );
}

export function DmRestoreChoices({
  hasBackup,
  passkey,
  onPasskey,
  onWords,
  onQr,
  onFresh,
  pending,
  freshPending,
  error,
  onRetry,
}: {
  hasBackup: boolean;
  passkey: boolean;
  onPasskey: () => void;
  onWords: () => void;
  onQr: () => void;
  onFresh: () => void;
  pending: boolean;
  freshPending: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const headingRef = useRef<HTMLParagraphElement>(null);
  const retrying = useRef(false);
  useEffect(() => {
    if (!pending && !freshPending) retrying.current = false;
  }, [pending, freshPending]);
  const retry = () => {
    if (!onRetry || pending || freshPending || retrying.current) return;
    retrying.current = true;
    const active = document.activeElement;
    const retryHadFocus =
      active instanceof HTMLElement &&
      Boolean(active.closest('[role="alert"]')) &&
      (active.textContent ?? '').includes('Try again');
    if (retryHadFocus) headingRef.current?.focus({ preventScroll: true });
    onRetry();
  };
  return (
    <div className="messages-backup">
      <p className="messages-backup-title" ref={headingRef} tabIndex={-1}>
        Restore history
      </p>
      <p className="messages-register-note">
        This device has no messages yet. Restore a backup, or take a code from a
        device that already has them.
      </p>
      <p className="messages-register-note">{DM_BACKUP_WALLET_COPY}</p>
      {error ? (
        <ListLoadError message={error} onRetry={onRetry ? retry : undefined} />
      ) : null}
      <OsSheetActions layout="stack" tone="frosted-primary" borderless>
        {hasBackup && passkey ? (
          <OsSheetAction
            type="button"
            variant="primary"
            ready
            pending={pending}
            pendingLabel="Unlocking passkey"
            onClick={onPasskey}
          >
            Unlock with passkey
          </OsSheetAction>
        ) : null}
        {hasBackup ? (
          <OsSheetAction type="button" variant="ghost" onClick={onWords}>
            Enter recovery words
          </OsSheetAction>
        ) : null}
        <OsSheetAction type="button" variant="ghost" onClick={onQr}>
          Receive on this device
        </OsSheetAction>
        <OsSheetAction
          type="button"
          variant="ghost"
          pending={freshPending}
          pendingLabel="Registering"
          onClick={onFresh}
        >
          Start fresh
        </OsSheetAction>
      </OsSheetActions>
    </div>
  );
}

export function DmPhraseEntry({
  pending,
  error,
  onSubmit,
  onBack,
}: {
  pending: boolean;
  error: string | null;
  onSubmit: (phrase: string) => void;
  onBack: () => void;
}) {
  const id = useId();
  const [phrase, setPhrase] = useState('');
  return (
    <form
      className="messages-backup"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(phrase);
      }}
    >
      <p className="messages-backup-title">Recovery words</p>
      <OsField label="12 words" htmlFor={id}>
        <textarea
          id={id}
          ref={markSheetInitialField}
          className={osFieldBorderedClassName}
          value={phrase}
          autoComplete="off"
          spellCheck={false}
          rows={4}
          aria-invalid={error ? true : undefined}
          onChange={(event) => setPhrase(event.target.value)}
        />
      </OsField>
      {error ? (
        <p className="messages-backup-error" role="alert">
          {error}
        </p>
      ) : null}
      <OsSheetActions layout="stack" tone="frosted-primary" borderless>
        <OsSheetAction
          type="submit"
          variant="primary"
          ready={phrase.trim().split(/\s+/).filter(Boolean).length === 12}
          pending={pending}
          pendingLabel="Checking words"
        >
          Restore
        </OsSheetAction>
        <OsSheetAction type="button" variant="ghost" onClick={onBack}>
          Back
        </OsSheetAction>
      </OsSheetActions>
    </form>
  );
}

export function DmPhraseReveal({
  words,
  slots,
  pending,
  error,
  onConfirm,
  onBack,
}: {
  words: string[];
  slots: number[];
  pending: boolean;
  error: string | null;
  onConfirm: (answers: string[]) => void;
  onBack: () => void;
}) {
  const [answers, setAnswers] = useState<string[]>(slots.map(() => ''));
  const ready = answers.every((answer) => answer.trim().length > 0);
  return (
    <form
      className="messages-backup"
      onSubmit={(event) => {
        event.preventDefault();
        onConfirm(answers);
      }}
    >
      <p className="messages-backup-title">Save these 12 words</p>
      <ol className="messages-word-list">
        {words.map((word, index) => (
          <li key={`${index}-${word}`}>
            <span>{index + 1}</span>
            {word}
          </li>
        ))}
      </ol>
      <p className="messages-register-note">
        Confirm three words. Backup stays pending until this matches.
      </p>
      <p className="messages-register-note">{DM_BACKUP_COVERS_COPY}</p>
      <p className="messages-register-note">{DM_BACKUP_WALLET_COPY}</p>
      {slots.map((slot, index) => (
        <OsField key={slot} label={`Word ${slot + 1}`}>
          <input
            className={osFieldBorderedClassName}
            value={answers[index] ?? ''}
            autoComplete="off"
            spellCheck={false}
            aria-label={`Word ${slot + 1}`}
            onChange={(event) => {
              const next = [...answers];
              next[index] = event.target.value;
              setAnswers(next);
            }}
          />
        </OsField>
      ))}
      {error ? (
        <p className="messages-backup-error" role="alert">
          {error}
        </p>
      ) : null}
      <OsSheetActions layout="stack" tone="frosted-primary" borderless>
        <OsSheetAction
          type="submit"
          variant="primary"
          ready={ready}
          pending={pending}
          pendingLabel="Saving backup"
        >
          Confirm words
        </OsSheetAction>
        <OsSheetAction type="button" variant="ghost" onClick={onBack}>
          Back
        </OsSheetAction>
      </OsSheetActions>
    </form>
  );
}

export function DmBackupSheet({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <OsGestureSheet
      open={open}
      onClose={onClose}
      verb={title}
      titleLabel={title}
      signal="message"
      closeAriaLabel={`Close ${title}`}
      backdropLabel={`Close ${title}`}
      size="tall"
      bodyClassName="profile-support-sheet-body"
      zIndex={SHEET_Z.nestedConfirm}
      footer={footer ? <OsSheetFooter>{footer}</OsSheetFooter> : undefined}
    >
      {children}
    </OsGestureSheet>
  );
}

export function DmQrPanel({
  title,
  code,
  imageUrl,
  exp,
  error,
  status,
  paste,
  onCopy,
  onBack,
}: {
  title: string;
  code: string | null;
  imageUrl: string | null;
  exp: number | null;
  error: string | null;
  status?: string | null;
  onCopy?: () => void;
  paste?: {
    value: string;
    onChange: (value: string) => void;
    onSubmit: (raw?: string) => void;
    pending: boolean;
  };
  onBack: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const scan = useDmQrScan({
    active: Boolean(paste) && !paste?.pending,
    onCode: (value) => {
      if (!paste || paste.pending) return;
      paste.onChange(value);
      paste.onSubmit(value);
    },
  });
  useEffect(() => {
    if (!exp) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [exp]);
  const expired = exp != null && exp <= now;
  return (
    <div className="messages-backup dm-compose-form" aria-label={title}>
      {exp ? (
        <p className="messages-register-note" role="status">
          {expired
            ? 'This code expired.'
            : `Expires in ${formatQrCountdown(exp, now)}`}
        </p>
      ) : null}
      {imageUrl ? (
        <img
          className="messages-qr"
          alt="History transfer QR"
          src={imageUrl}
          width={280}
          height={280}
        />
      ) : null}
      {status ? (
        <p className="messages-register-note" role="status">
          {status}
        </p>
      ) : null}
      {code ? (
        <OsField label="Transfer code">
          <textarea
            className={`${osFieldBorderedClassName} messages-transfer-code`}
            readOnly
            rows={3}
            value={code}
            aria-label="Transfer code"
          />
        </OsField>
      ) : null}
      {code && onCopy ? (
        <OsSheetActions layout="stack" tone="frosted-primary" borderless>
          <OsSheetAction type="button" variant="ghost" onClick={onCopy}>
            Copy code
          </OsSheetAction>
        </OsSheetActions>
      ) : null}
      {paste ? (
        <>
          <div className="ticket-door-camera-stage">
            <div
              className={
                scan.cameraActive
                  ? 'ticket-door-camera is-live'
                  : 'ticket-door-camera-host'
              }
              aria-hidden={!scan.cameraActive}
            >
              <video
                ref={scan.videoRef}
                className="ticket-door-video"
                playsInline
                muted
                aria-label="Transfer camera"
              />
            </div>
          </div>
          {scan.cameraError ? (
            <p className="messages-register-note" role="status">
              {scan.cameraError} Paste a transfer code instead.
            </p>
          ) : (
            <p className="messages-register-note">
              Point the camera at the code on the other device, or paste it
              below.
            </p>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              paste.onSubmit();
            }}
          >
            <OsField label="Paste a transfer code">
              <textarea
                className={osFieldBorderedClassName}
                rows={4}
                value={paste.value}
                aria-label="Paste a transfer code"
                onChange={(event) => paste.onChange(event.target.value)}
              />
            </OsField>
            <OsSheetActions layout="stack" tone="frosted-primary" borderless>
              <OsSheetAction
                type="submit"
                variant="primary"
                ready={paste.value.trim().length > 0}
                pending={paste.pending}
                pendingLabel="Sending history"
              >
                Send history
              </OsSheetAction>
            </OsSheetActions>
          </form>
        </>
      ) : null}
      {error ? (
        <p className="messages-backup-error" role="alert">
          {error}
        </p>
      ) : null}
      <OsSheetActions layout="stack" tone="frosted-primary" borderless>
        <OsSheetAction type="button" variant="ghost" onClick={onBack}>
          Back
        </OsSheetAction>
      </OsSheetActions>
    </div>
  );
}

export function DmShownWords({
  words,
  onBack,
}: {
  words: string[];
  onBack: () => void;
}) {
  return (
    <div className="messages-backup">
      <p className="messages-backup-title">Recovery words</p>
      <ol className="messages-word-list">
        {words.map((word, index) => (
          <li key={`${index}-${word}`}>
            <span>{index + 1}</span>
            {word}
          </li>
        ))}
      </ol>
      <OsSheetActions layout="stack" tone="frosted-primary" borderless>
        <OsSheetAction type="button" variant="ghost" onClick={onBack}>
          Back
        </OsSheetAction>
      </OsSheetActions>
    </div>
  );
}
