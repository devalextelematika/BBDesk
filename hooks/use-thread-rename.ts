import { useEffect, useRef, useState, type RefObject } from "react";
import type { useSdk } from "@get-bb/plugin-sdk/app";
import { renameKey, type ThreadRenaming } from "../components/thread-rename";
import { activeRenames, applyRenames, type PendingRename } from "../thread-titles";
import type { Thread } from "../workspace-selectors";

/** Owns the open title editor and shows a saved title until BB's live list confirms it. */
export function useThreadRename({ threads, sdk, root, onError }: {
  threads: readonly Thread[]; sdk: ReturnType<typeof useSdk>; root: RefObject<HTMLElement | null>; onError: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [pending, setPending] = useState<ReadonlyMap<string, PendingRename>>(new Map());
  const restoreFocus = useRef<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // Forget a confirmed title, so it cannot reappear if the old name ever returns.
  useEffect(() => { setPending(current => activeRenames(current, threads)); }, [threads, pending]);
  useEffect(() => {
    const key = restoreFocus.current;
    restoreFocus.current = null;
    if (!key || editing) return;
    Array.from(root.current?.querySelectorAll<HTMLElement>("[data-rename-key]") ?? []).find(node => node.dataset.renameKey === key)?.focus();
  }, [editing, root]);
  const renamed = applyRenames(threads, pending);
  const byId = new Map(renamed.map(thread => [thread.id, thread]));

  async function save(thread: Thread, title: string) {
    const live = threads.find(row => row.id === thread.id);
    const entry: PendingRename = { title, previous: live?.title ?? null };
    setPending(current => new Map(current).set(thread.id, entry));
    try { await sdk.threads.update({ threadId: thread.id, title }); }
    catch {
      if (!mounted.current) return;
      // A later rename of the same thread keeps its own pending title.
      setPending(current => {
        if (current.get(thread.id) !== entry) return current;
        const next = new Map(current); next.delete(thread.id); return next;
      });
      onError();
    }
  }
  const renaming: ThreadRenaming = {
    editing, threads: byId,
    start: (place, id) => { if (byId.has(id)) setEditing(renameKey(place, id)); },
    close: (place, id, focus) => {
      const key = renameKey(place, id);
      if (focus) restoreFocus.current = key;
      setEditing(current => current === key ? null : current);
    },
    save: (id, title) => { const thread = byId.get(id); if (thread) void save(thread, title); },
  };
  return { threads: renamed, renaming };
}
