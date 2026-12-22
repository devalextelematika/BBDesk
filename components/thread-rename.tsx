import { cloneElement, createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type ReactElement } from "react";
import { experimental_ThreadActionsContextMenu as ThreadActionsContextMenu } from "@get-bb/plugin-sdk/app";
import { useTranslation } from "../use-translation";
import { editableTitle, nextTitle } from "../thread-titles";
import type { Thread } from "../workspace-selectors";

export type RenamePlace = "tab" | "overflow" | "chat" | "history";
export interface ThreadRenaming {
  /** Key of the open editor: one thread can be listed in several places. */
  editing: string | null;
  threads: ReadonlyMap<string, Thread>;
  start(place: RenamePlace, id: string): void;
  close(place: RenamePlace, id: string, focus: boolean): void;
  save(id: string, title: string): void;
}
export const renameKey = (place: RenamePlace, id: string) => `${place}:${id}`;
export const ThreadRenamingContext = createContext<ThreadRenaming>({ editing: null, threads: new Map(), start() {}, close() {}, save() {} });

// The compact drawer reports no close-focus event, so rename starts after it has gone.
const drawerCloseDelay = 400;
// Closing menus can still move focus just after the editor opens.
const focusGrace = 800;

function TitleEditor({ place, thread }: { place: RenamePlace; thread: Thread }) {
  const { t: tr } = useTranslation();
  const renaming = useContext(ThreadRenamingContext);
  const current = useRef(renaming); current.current = renaming;
  const [initial] = useState(() => editableTitle(thread));
  const [value, setValue] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const openedAt = useRef(Date.now());
  const id = thread.id;
  function finish(save: boolean, focus: boolean) {
    if (finished.current) return;
    finished.current = true;
    const title = save ? nextTitle(initial, input.current?.value ?? value) : null;
    if (title) current.current.save(id, title);
    current.current.close(place, id, focus);
  }
  const latestFinish = useRef(finish); latestFinish.current = finish;
  useLayoutEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  useEffect(() => {
    // Capture runs before an outside press can unmount the list holding this editor.
    const outside = (event: PointerEvent) => { if (!input.current?.contains(event.target as Node)) latestFinish.current(true, false); };
    document.addEventListener("pointerdown", outside, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      current.current.close(place, id, false);
    };
  }, [place, id]);
  return <input ref={input} type="text" className="db-thread-rename" data-place={place} value={value} autoComplete="off"
    aria-label={tr("renameThread", { name: thread.displayTitle })} onChange={event => setValue(event.target.value)}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.nativeEvent.isComposing) return;
      if (event.key !== "Enter" && event.key !== "Escape" && event.key !== "Tab") return;
      event.preventDefault();
      finish(event.key !== "Escape", true);
    }}
    onBlur={() => {
      // Switching windows keeps the input active; the edit continues on return.
      if (finished.current || document.activeElement === input.current) return;
      if (Date.now() - openedAt.current < focusGrace) { setTimeout(() => { if (!finished.current) input.current?.focus(); }, 100); return; }
      finish(true, false);
    }}/>;
}

/** Wraps a thread's button with BB's thread menu, double-click and F2, and swaps it for the title editor. */
export function RenameableThread({ place, id, children, onMenuOpenChange }: {
  place: RenamePlace; id: string; children: ReactElement<ComponentPropsWithoutRef<"button">>; onMenuOpenChange?: (open: boolean) => void;
}) {
  const { t: tr } = useTranslation();
  const { editing, threads, start } = useContext(ThreadRenamingContext);
  const requested = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (requested.current) clearTimeout(requested.current); }, []);
  const thread = threads.get(id);
  if (!thread) return children;
  if (editing === renameKey(place, id)) return <TitleEditor place={place} thread={thread}/>;
  function begin() {
    if (requested.current) clearTimeout(requested.current);
    requested.current = null;
    start(place, id);
  }
  const button = children.props;
  // Opening an entry of the overflow list closes the list, so a double click cannot reach it.
  const doubleClick = place !== "overflow";
  return <ThreadActionsContextMenu
    thread={{ id, projectId: thread.projectId, parentThreadId: thread.parentThreadId, parentNotifications: thread.parentNotifications,
      archivedAt: thread.archivedAt, pinnedAt: thread.pinnedAt, sectionId: thread.sectionId, isUnread: thread.isUnread, status: thread.status,
      environment: thread.environment?.id ? { id: thread.environment.id, path: thread.environment.path } : null }}
    requestRename={() => {
      if (requested.current) clearTimeout(requested.current);
      requested.current = setTimeout(begin, drawerCloseDelay);
    }}
    onOpenChange={onMenuOpenChange}
    onCloseAutoFocus={event => { if (requested.current) { event.preventDefault(); begin(); } }}>
    {cloneElement(children, {
      "data-rename-key": renameKey(place, id),
      title: doubleClick && button.title ? `${button.title} · ${tr("renameHelp")}` : button.title,
      onDoubleClick: doubleClick ? begin : undefined,
      onKeyDown: event => {
        if (event.key === "F2" && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) { event.preventDefault(); event.stopPropagation(); begin(); return; }
        button.onKeyDown?.(event);
      },
    } as ComponentPropsWithoutRef<"button">)}
  </ThreadActionsContextMenu>;
}

/**
 * The open chat's header collapses on click. On the title itself that waits for a
 * possible second click; other parts and the keyboard respond at once.
 */
export function useTitleClick(run: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(run); latest.current = run;
  const cancel = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => cancel, []);
  return (event: { detail: number; target: EventTarget }) => {
    cancel();
    if (event.detail === 0 || !(event.target as Element).closest?.(".db-thread-title")) { latest.current(); return; }
    if (event.detail === 1) timer.current = setTimeout(() => { timer.current = null; latest.current(); }, 300);
  };
}
