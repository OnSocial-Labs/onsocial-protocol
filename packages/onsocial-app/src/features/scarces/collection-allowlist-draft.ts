/** True when the create-drop selection differs from the list the sheet opened with. */
export function allowlistDraftChanged(
  opened: Readonly<Record<string, number>>,
  current: Readonly<Record<string, number>>
): boolean {
  const openedIds = Object.keys(opened);
  const currentIds = Object.keys(current);
  if (openedIds.length !== currentIds.length) return true;
  for (const id of currentIds) {
    if (!Object.prototype.hasOwnProperty.call(opened, id)) return true;
    if (opened[id] !== current[id]) return true;
  }
  return false;
}

/** Create-drop commit. Done keeps adds, removals, and a cleared list. */
export function allowlistDraftActionLabel(
  dirty: boolean,
  count: number
): string {
  if (!dirty && count === 0) return 'Select accounts';
  return 'Done';
}

export function allowlistDraftCanCommit(opts: {
  dirty: boolean;
  count: number;
  pasteBusy: boolean;
  max: number;
}): boolean {
  if (opts.pasteBusy || opts.count > opts.max) return false;
  if (opts.dirty) return true;
  return opts.count > 0;
}

export function allowlistSheetActionLabel(opts: {
  count: number;
  pending: boolean;
  draft: boolean;
  dirty: boolean;
}): string {
  if (opts.pending) return 'Saving…';
  if (opts.draft) return allowlistDraftActionLabel(opts.dirty, opts.count);
  if (!opts.dirty) return 'Done';
  if (opts.count === 1) return 'Save 1 account';
  return `Save ${opts.count} accounts`;
}

/** Applied draft keeps accounts that still have a mint cap. */
export function allowlistDraftEntries(
  entries: readonly { account_id: string; allocation: number }[]
): { account_id: string; allocation: number }[] {
  return entries.filter((entry) => entry.allocation > 0);
}
