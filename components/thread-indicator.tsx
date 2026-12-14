import { createContext, useContext, useEffect, useRef } from "react";

export const ThreadPins = createContext<ReadonlyMap<string, { pinned?: boolean }>>(new Map());

export function ThreadIndicator({ threadId, tone, title, subagent = false }: { threadId: string; tone: string; title?: string; subagent?: boolean }) {
  const pinned = useContext(ThreadPins).get(threadId)?.pinned;
  const element = useRef<HTMLSpanElement>(null);
  const working = tone === "running" || tone === "waiting";
  useEffect(() => {
    const node = element.current;
    if (!working || !node) return;
    let visible = typeof IntersectionObserver === "undefined";
    const update = () => node.style.setProperty("--db-animation-play", visible && !document.hidden ? "running" : "paused");
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      update();
    });
    observer?.observe(node);
    document.addEventListener("visibilitychange", update);
    update();
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [working]);
  return <span ref={element} data-pinned={pinned || undefined} className={`db-dot ${tone}${working ? " db-working" : ""}`} title={title} aria-hidden="true">
    {tone === "completed" && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d="m5 12 4 4L19 6"/></svg>}
    {working && (subagent ? <svg className="db-subagent-working" width="12" height="12" viewBox="0 0 24 24" focusable="false">
      <g transform="translate(-2 2)"><g className="db-working-ring">
        <circle cx="12" cy="12" r="6.5" pathLength="100" strokeDasharray="16 9" transform="rotate(16.2 12 12)"/>
      </g></g>
      <circle cx="20" cy="4" r="3" fill="currentColor" stroke="none"/>
    </svg> : <svg className="db-working-ring" width="12" height="12" viewBox="0 0 24 24" focusable="false">
      <circle cx="12" cy="12" r="8" pathLength="100" strokeDasharray="16 9" transform="rotate(16.2 12 12)"/>
    </svg>)}
  </span>;
}
