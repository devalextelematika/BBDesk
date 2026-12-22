import type { Thread } from "./workspace-selectors";

/** A title sent to BB, shown while the live list still reports `previous`. */
export interface PendingRename { title: string; previous: string | null }

const waiting = (thread: Thread, rename: PendingRename) => (thread.title ?? null) === rename.previous;

/** What the editor starts from: the stored title, which keeps mentions editable. */
export function editableTitle(thread: Thread): string {
  return thread.title ?? thread.titleFallback ?? thread.displayTitle;
}

/** The title to save, or null when the text is blank or unchanged. */
export function nextTitle(initial: string, value: string): string | null {
  const title = value.trim();
  return title && title !== initial.trim() ? title : null;
}

export function applyRenames(threads: readonly Thread[], pending: ReadonlyMap<string, PendingRename>): readonly Thread[] {
  if (!pending.size) return threads;
  return threads.map(thread => {
    const rename = pending.get(thread.id);
    return rename && waiting(thread, rename) ? { ...thread, title: rename.title, displayTitle: rename.title } : thread;
  });
}

/** Drops entries that BB confirmed, replaced or removed; keeps the map when nothing changed. */
export function activeRenames(pending: ReadonlyMap<string, PendingRename>, threads: readonly Thread[]): ReadonlyMap<string, PendingRename> {
  if (!pending.size) return pending;
  const byId = new Map(threads.map(thread => [thread.id, thread]));
  const next = new Map([...pending].filter(([id, rename]) => { const thread = byId.get(id); return thread && waiting(thread, rename); }));
  return next.size === pending.size ? pending : next;
}
