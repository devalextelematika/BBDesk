import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useDashboardResults } from "../hooks/use-dashboard-results";
import { readStored, writeStored } from "../browser-storage";
import { observeResize, trapTab } from "../dom-utils";
import type { ResultSummary } from "../results-contract";
import type { Translator } from "../i18n";
import { Icon } from "./ui/icon";
import { ResultColumn } from "./result-column";

type Preference = { height: number; collapsed: boolean; selected: string; project: string; source: string; seen: Record<string, number>; materials: Record<string, string> };
const storageKey = "bb-dashboard:results:global:v2";
const sourceKey = (row: { projectId: string; source: { kind: string; id: string } }) => JSON.stringify([row.projectId, row.source.kind, row.source.id]);
const focusable = 'button:not(:disabled),select,a[href],iframe,[tabindex="0"]';

export function DashboardResults({ projects, tr }: { projects: readonly { id: string; name: string }[]; tr: Translator }) {
  const { items, rpc, error, refresh } = useDashboardResults();
  const [pref, setPref] = useState<Preference>(() => readStored(storageKey, value => {
    const p = value as Partial<Preference> | null;
    return { height: typeof p?.height === "number" && Number.isFinite(p.height) ? Math.max(96, Math.min(800, p.height)) : 112,
      collapsed: p?.collapsed === true, selected: typeof p?.selected === "string" ? p.selected : "", project: typeof p?.project === "string" ? p.project : "", source: typeof p?.source === "string" ? p.source : "",
      seen: p?.seen && typeof p.seen === "object" ? Object.fromEntries(Object.entries(p.seen).filter(([, v]) => typeof v === "number")) : {},
      materials: p?.materials && typeof p.materials === "object" ? Object.fromEntries(Object.entries(p.materials).filter(([, v]) => typeof v === "string")) : {} };
  }, { height: 112, collapsed: false, selected: "", project: "", source: "", seen: {}, materials: {} }));
  const [expanded, setExpanded] = useState(false);
  const [picker, setPicker] = useState(false);
  const [available, setAvailable] = useState(600);
  const [contentError, setContentError] = useState(false);
  const [removingIds, setRemovingIds] = useState<string[]>([]);
  const removing = useRef(new Set<string>());
  const mounted = useRef(true);
  const panel = useRef<HTMLElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const popupId = useId();
  const project = projects.some(row => row.id === pref.project) ? pref.project : "";
  const projectItems = project ? items.filter(row => row.projectId === project) : items;
  const source = projectItems.some(row => sourceKey(row) === pref.source) ? pref.source : "";
  const filtered = source ? projectItems.filter(row => sourceKey(row) === source) : projectItems;
  const groups = new Map<string, ResultSummary[]>();
  for (const row of filtered) { const key = sourceKey(row); const group = groups.get(key) ?? []; group.push(row); groups.set(key, group); }
  const columns = [...groups.entries()].map(([key, rows]) => ({ key, row: rows.find(row => row.id === pref.materials[key]) ?? rows.find(row => row.id === pref.selected) ?? rows[0] }));
  const selected = columns.find(({ row }) => row.id === pref.selected)?.row ?? columns[0]?.row;
  const projectName = (id: string) => projects.find(row => row.id === id)?.name ?? id;
  const maximum = Math.max(30, Math.min(available * .25, available - 240));
  const collapsed = pref.collapsed || maximum < 96;
  const height = collapsed ? 30 : Math.min(pref.height, maximum);
  const unread = items.filter(row => (pref.seen[row.id] ?? 0) < row.version).length;
  const markSeen = useCallback((id: string, version: number) => setPref(p => p.seen[id] === version ? p : ({ ...p, seen: { ...p.seen, [id]: version } })), []);
  useEffect(() => writeStored(storageKey, pref), [pref]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useLayoutEffect(() => {
    const parent = panel.current?.parentElement;
    if (!parent) return;
    return observeResize(parent, () => { if (parent.clientHeight) setAvailable(parent.clientHeight); });
  }, [items.length > 0, error]);
  useLayoutEffect(() => {
    if (!expanded || !panel.current) return;
    const current = panel.current;
    const siblings = Array.from(current.parentElement?.children ?? []).filter(node => node !== current) as HTMLElement[];
    const previous = siblings.map(node => node.inert);
    siblings.forEach(node => { node.inert = true; });
    settingsButton.current?.focus();
    return () => { siblings.forEach((node, index) => { node.inert = previous[index]; }); settingsButton.current?.focus(); };
  }, [expanded]);
  useLayoutEffect(() => { if (picker) popup.current?.querySelector<HTMLElement>(focusable)?.focus(); }, [picker]);
  useEffect(() => {
    if (!picker) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !popup.current?.contains(event.target) && !settingsButton.current?.contains(event.target)) setPicker(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [picker]);
  useEffect(() => { if (!items.length) { setExpanded(false); setPicker(false); } }, [items.length]);
  function closePicker() { setPicker(false); settingsButton.current?.focus(); }
  function changeView(view: "normal" | "expanded" | "collapsed") {
    setExpanded(view === "expanded");
    setPref(p => ({ ...p, collapsed: view === "collapsed" }));
    closePicker();
  }
  async function dismiss(row: ResultSummary) {
    if (removing.current.has(row.id)) return;
    removing.current.add(row.id);
    setRemovingIds([...removing.current]); setContentError(false);
    settingsButton.current?.focus();
    try { await rpc.call("results_v1_dismiss", { projectId: row.projectId, id: row.id, expectedVersion: row.version }); await refresh(); }
    catch { if (mounted.current) setContentError(true); }
    finally { removing.current.delete(row.id); if (mounted.current) setRemovingIds([...removing.current]); }
  }
  if (!items.length && !error) return null;
  const sources = [...new Map(projectItems.map(row => [sourceKey(row), row])).entries()];
  return <section ref={panel} className="db-results" data-expanded={expanded} data-collapsed={collapsed && !expanded}
    style={{ "--db-results-height": height + "px", "--db-results-popup-height": Math.max(96, Math.min(450, available - (expanded ? 44 : height) - 8)) + "px" } as CSSProperties}
    role={expanded ? "dialog" : "region"} aria-label={tr("resultsTitle")}
    onKeyDown={event => {
      if (event.defaultPrevented || !expanded) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setExpanded(false); }
      trapTab(event, event.currentTarget, focusable);
    }}>
    {!collapsed && !expanded && <div className="db-results-resize" role="separator" tabIndex={0} aria-label={tr("resultsResize")} aria-orientation="horizontal" aria-valuemin={96} aria-valuemax={Math.round(maximum)} aria-valuenow={Math.round(height)}
      onKeyDown={event => {
        let next = height;
        if (event.key === "ArrowUp") next += event.shiftKey ? 40 : 10;
        else if (event.key === "ArrowDown") next -= event.shiftKey ? 40 : 10;
        else if (event.key === "Home") next = 96;
        else if (event.key === "End") next = maximum;
        else return;
        event.preventDefault(); setPref(p => ({ ...p, height: Math.max(96, Math.min(maximum, next)) }));
      }} onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); event.currentTarget.dataset.start = String(event.clientY); event.currentTarget.dataset.height = String(height); }}
      onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) { const node = event.currentTarget; const next = Number(node.dataset.height) + Number(node.dataset.start) - event.clientY; setPref(p => ({ ...p, height: Math.max(96, Math.min(maximum, next)) })); } }}/ >}
    <div className="db-results-rail">
      <button ref={settingsButton} className="db-icon-btn db-results-settings" type="button" aria-label={tr("resultsSettings")} title={tr("resultsSettings") + (unread ? " · " + tr("resultsUpdated", { count: unread }) : "")} aria-haspopup="dialog" aria-expanded={picker} aria-controls={popupId}
        onClick={() => setPicker(p => !p)}><Icon name="Settings2"/></button>
      {!expanded && <button type="button" className="db-icon-btn" aria-label={tr("resultsExpand")} title={tr("resultsExpand")} onClick={() => changeView("expanded")}><Icon name="Maximize2"/></button>}
      {(expanded || collapsed) && <button type="button" className="db-icon-btn" aria-label={tr("resultsRestore")} title={tr("resultsRestore")} disabled={maximum < 96} onClick={() => changeView("normal")}><Icon name="Restore"/></button>}
      {(expanded || !collapsed) && <button type="button" className="db-icon-btn" aria-label={tr("resultsCollapse")} title={tr("resultsCollapse")} onClick={() => changeView("collapsed")}><Icon name="ChevronDown"/></button>}
    </div>
    {picker && <div ref={popup} className="db-results-popup" id={popupId} role="dialog" aria-label={tr("resultsSettings")}
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closePicker(); } else if (event.key === "Tab") { trapTab(event, event.currentTarget, focusable); event.stopPropagation(); } }}>
      <div className="db-results-popup-heading"><strong>{tr("resultsSettings")}</strong><button className="db-icon-btn" aria-label={tr("resultsCloseSettings")} onClick={closePicker}><Icon name="X"/></button></div>
      <label>{tr("resultsProject")}<select value={project} onChange={event => setPref(p => ({ ...p, project: event.target.value, source: "", selected: "" }))}>
        <option value="">{tr("resultsAllProjects")}</option>{projects.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select></label>
      <label>{tr("resultsSource")}<select value={source} onChange={event => setPref(p => ({ ...p, source: event.target.value, selected: "" }))}>
        <option value="">{tr("resultsAll")}</option>{sources.map(([key, row]) => <option key={key} value={key}>{(project ? "" : projectName(row.projectId) + " → ") + row.source.label}</option>)}
      </select></label>
      <label>{tr("resultsMaterial")}<select value={selected?.id ?? ""} onChange={event => {
        const row = filtered.find(row => row.id === event.target.value);
        if (row) setPref(p => ({ ...p, selected: row.id, materials: { ...p.materials, [sourceKey(row)]: row.id } }));
      }}>
        {!filtered.length && <option value="">{tr("resultsNoMatches")}</option>}
        {filtered.map(row => <option key={row.id} value={row.id}>{row.title} · {projectName(row.projectId)} · {row.source.label}{(pref.seen[row.id] ?? 0) < row.version ? " · " + tr("resultsNew") : ""}</option>)}
      </select></label>
    </div>}
    {(!collapsed || expanded) && <div className="db-results-body">
      {(error || contentError) && <div className="db-results-error" role="alert">{tr("resultsError")} <button onClick={() => { setContentError(false); void refresh(); }}>{tr("resultsRetry")}</button></div>}
      <div className="db-results-columns">
        {columns.map(({ key, row }) => <ResultColumn key={key} summary={row} projectName={projectName(row.projectId)} active={selected?.id === row.id}
          onActivate={() => setPref(p => p.selected === row.id ? p : ({ ...p, selected: row.id }))} onSeen={markSeen} onRemove={() => void dismiss(row)} removing={removingIds.includes(row.id)} tr={tr}/>)}
        {!columns.length && !error && <div className="db-results-content">{tr("resultsNoMatches")}</div>}
      </div>
    </div>}
  </section>;
}
