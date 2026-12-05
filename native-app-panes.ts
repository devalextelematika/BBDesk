import type { ExperimentalSidebarNavigationState } from "@get-bb/plugin-sdk/app";
import { readStored, writeStored } from "./browser-storage";

type Navigation = ExperimentalSidebarNavigationState;
type Destination = { pluginId: string; path: string };
type Binding = Destination & { id: string; paneId: string; managed: boolean };
type HostPane = Destination & { node: HTMLElement };

const paneSelector = "[data-split-pane-id]";
const routesKey = "bb-dashboard:native-app-routes:v1";

const limit = 8;
const bindings = new Map<string, Binding>();
let requested: { id: string; pluginId: string; started: number; manage: boolean } | null = null;

export function appPaneEngine(version: string) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version);
  if (!match) return null;
  return Number(match[1]) > 0 || Number(match[2]) >= 51 ? "host" : "frame";
}

// BB persists the registered path (which may differ from the navigation id).
// Read the host layout without changing the saved pane tree.
function hostLayout() {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(paneSelector));
  const read = (area: "session" | "local") => readStored("bb.splitLayout", value => value as
    { version?: number; layout?: { root?: unknown } } | null, null, area);
  const stored = read("session") ?? read("local");
  const panes: HostPane[] = [];
  const paneIds = new Set(nodes.map(node => node.dataset.splitPaneId));
  function visit(raw: unknown, depth: number) {
    if (!raw || typeof raw !== "object" || depth > limit) return;
    if ("children" in raw && Array.isArray(raw.children)) {
      raw.children.slice(0, limit).forEach(child => visit(child, depth + 1));
      return;
    }
    if (!("paneId" in raw && "content" in raw)) return;
    if (typeof raw.paneId === "string") paneIds.add(raw.paneId);
    const c = raw.content;
    if (!c || typeof c !== "object" || !("kind" in c) || c.kind !== "plugin-panel"
      || !("pluginId" in c) || typeof c.pluginId !== "string"
      || !("panelPath" in c) || typeof c.panelPath !== "string") return;
    const node = nodes.find(n => n.dataset.splitPaneId === raw.paneId);
    if (node) panes.push({ node, pluginId: c.pluginId, path: c.panelPath });
  }
  if (stored?.version === 1) visit(stored.layout?.root, 0);
  return { panes, paneIds };
}

function readBindings() {
  if (!bindings.size) {
    const saved = readStored(routesKey, raw => Array.isArray(raw) ? raw : [], [], "session");
    for (const r of saved) {
      if (typeof r?.id === "string" && typeof r.pluginId === "string" && typeof r.path === "string"
        && typeof r.paneId === "string" && typeof r.managed === "boolean") bindings.set(r.id, r);
    }
  }
  return bindings;
}
function resolvePane(id: string, navigation: Navigation, panes: HostPane[]) {
  const known = readBindings().get(id);
  if (known) return panes.find(p => p.pluginId === known.pluginId && p.path === known.path);
  const item = navigation.items.find(i => i.id === id);
  const candidates = panes.filter(p => p.pluginId === item?.pluginId);
  if (candidates.length === 1 && navigation.items.filter(i => i.pluginId === item?.pluginId).length === 1) return candidates[0];
}

// The first native split can remount BBDesk. Keep this short-lived observer
// outside DashboardPage so it can fold the incoming cell before the first paint.
let placement: { id: string; finish: () => void } | null = null;
function preparePlacement(id: string, pluginId: string, previous: Set<string | undefined>) {
  const style = document.createElement("style");
  style.textContent = `
    [data-bbdesk-incoming] { flex:0 0 0px!important; min-width:0!important; min-height:0!important; opacity:0; pointer-events:none; overflow:hidden }
    [data-split-resize-grid-boundary]:has(+ [data-bbdesk-incoming]),
    [data-bbdesk-incoming]:first-child + [data-split-resize-grid-boundary] { display:none!important }
    [data-bbdesk-awaiting] { flex-grow:var(--bbdesk-awaiting-grow)!important }
  `;
  document.head.append(style);
  let incoming: HTMLElement | null = null;
  let desk: HTMLElement | null = null;
  function mark() {
    if (incoming?.isConnected && desk?.isConnected) return;
    const pane = document.querySelector<HTMLElement>('[data-split-pane-id][data-focused="true"]');
    if (!pane || previous.has(pane.dataset.splitPaneId)) return;
    const content = pane.querySelector<HTMLElement>('[data-testid="plugin-panel-body"] > [data-bb-plugin]');
    if (content && content.dataset.bbPlugin !== pluginId) return;
    const cell = pane.parentElement;
    const grid = cell?.parentElement;
    if (!cell || !grid?.hasAttribute("data-split-resize-grid-root")) return;
    incoming = cell;
    cell.setAttribute("data-bbdesk-incoming", "");
    desk = grid.querySelector<HTMLElement>(':scope > div:has(> [data-split-pane-id] [data-testid="plugin-panel-body"] > [data-bb-plugin="dashboard"])');
    if (desk) {
      // BB has already divided the space. Give the incoming share back to
      // BBDesk until its own column or accordion has real coordinates.
      let grow = Number(desk.style.flexGrow) || 1;
      for (const sibling of Array.from(grid.children)) {
        if (sibling instanceof HTMLElement && (sibling === cell || sibling.hasAttribute("data-bbdesk-cell")))
          grow += Number(sibling.style.flexGrow) || 1;
      }
      desk.style.setProperty("--bbdesk-awaiting-grow", String(grow));
      desk.setAttribute("data-bbdesk-awaiting", "");
    }
  }
  const observer = new MutationObserver(mark);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-focused", "data-split-pane-id"] });
  // Release even if navigation is cancelled or the destination never mounts.
  const timeout = window.setTimeout(finish, 2000);
  function finish() {
    observer.disconnect();
    window.clearTimeout(timeout);
    incoming?.removeAttribute("data-bbdesk-incoming");
    desk?.removeAttribute("data-bbdesk-awaiting");
    desk?.style.removeProperty("--bbdesk-awaiting-grow");
    style.remove();
    placement = null;
  }
  placement = { id, finish };
}

/** No ninth activation: BB would replace the focused pane, often BBDesk itself. */
export function openHostApp(id: string, navigation: Navigation, manage: boolean, beforeOpen?: () => void): "opened" | "full" | "pending" {
  const item = navigation.items.find(i => i.id === id);
  if (item?.action.kind !== "open-plugin-panel") {
    beforeOpen?.();
    navigation.actions.activate(id, { target: "split" });
    return "opened";
  }
  const { panes, paneIds } = hostLayout();
  const existing = resolvePane(id, navigation, panes);
  if (!existing && paneIds.size >= limit) return "full";
  if (requested && Date.now() - requested.started < 1200 && requested.id !== id) return "pending";
  placement?.finish();
  requested = { id, pluginId: item.action.pluginId, started: Date.now(), manage };
  beforeOpen?.();
  if (existing) {
    bind(id, existing, manage);
    requested = null;
    if (!manage) resetHostPane(existing.node);
    existing.node.focus({ preventScroll: true });
  } else {
    if (manage) preparePlacement(id, item.action.pluginId, paneIds);
    try { navigation.actions.activate(id, { target: "split" }); }
    catch (error) {
      placement?.finish();
      requested = null;
      throw error;
    }
  }
  return "opened";
}

function rememberActivation(nav: Navigation, panes: HostPane[]) {
  const active = panes.find(p => p.node.dataset.focused === "true");
  const id = nav.activeItemId;
  // Focus, the URL and the navigation model update independently. Learn a
  // route only while confirming that exact launcher action; switching between
  // panels of the same plugin must never rewrite their identities.
  if (!requested || requested.id !== id || !active || requested.pluginId !== active.pluginId ||
      Date.now() - requested.started > 10000) return;
  const path = "/plugins/" + encodeURIComponent(active.pluginId) + "/" + active.path;
  if (window.location.pathname !== path && !window.location.pathname.startsWith(path + "/")) return;
  bind(id, active, requested.manage);
  requested = null;
}

function bind(id: string, pane: HostPane, managed: boolean) {
  readBindings().set(id, { id, pluginId: pane.pluginId, path: pane.path, paneId: pane.node.dataset.splitPaneId!, managed });
  writeStored(routesKey, Array.from(bindings.values()), "session");
}

function ownedPanes(panes: HostPane[]) {
  const owned = new Map<string, HostPane>();
  for (const binding of readBindings().values()) {
    const pane = panes.find(p => p.node.dataset.splitPaneId === binding.paneId &&
      p.pluginId === binding.pluginId && p.path === binding.path);
    if (binding.managed && pane) owned.set(binding.id, pane);
  }
  return owned;
}

function resetHostPane(node: HTMLElement) {
  node.removeAttribute("data-bbdesk-slot-pane");
  node.removeAttribute("data-bbdesk-hidden");
  node.parentElement?.removeAttribute("data-bbdesk-cell");
  for (const name of ["x", "y", "w", "h", "clip"]) node.style.removeProperty("--bbdesk-" + name);
}

export function releaseHostApp(id: string, close: boolean) {
  const pane = ownedPanes(hostLayout().panes).get(id);
  if (!pane) return true;
  if (close) {
    const button = pane.node.querySelector<HTMLButtonElement>('[data-testid="app-page-header-content-row"] button:has([data-icon="ClosePluginPane"])');
    if (!button) return false;
    button.click();
    bind(id, pane, false);
    return true;
  }
  bind(id, pane, false);
  resetHostPane(pane.node);
  pane.node.focus({ preventScroll: true });
  return true;
}

// BB owns the mounted panel and its SDK context. BBDesk owns the slot, headings,
// dividers and accordion state. Leave both React trees in their original parents.
export function observeHostApps(nav: () => Navigation | null, root: () => HTMLElement | null,
  onApps: (ids: string[]) => void) {
  let previousIds: string[] | null = null;
  let scheduled = 0;
  let disposed = false;
  const attached = new Set<HTMLElement>();
  const observed = new Set<Element>();
  const style = document.createElement("style");
  style.textContent = `
    [data-bbdesk-cell] {flex:0 0 0px!important; min-width:0!important; min-height:0!important}
    [data-split-resize-grid-boundary]:has(+ [data-bbdesk-cell]),
    [data-bbdesk-cell]:first-child + [data-split-resize-grid-boundary] {display:none!important}
    [data-bbdesk-slot-pane] {position:fixed!important; left:var(--bbdesk-x); top:var(--bbdesk-y);
      width:var(--bbdesk-w); height:var(--bbdesk-h); z-index:1; clip-path:var(--bbdesk-clip); background:var(--background)}
    [data-bbdesk-slot-pane][data-bbdesk-hidden] {display:none!important}
    [data-bbdesk-slot-pane] header:has(> [data-testid="app-page-header-content-row"]) {display:none!important}
    [data-bbdesk-desk-cell] {flex-grow:var(--bbdesk-grow)!important}
    /* BB reserves the toggle's space in its rightmost pane. When that pane
       is inside BBDesk, our expanded header becomes the visible right edge. */
    [data-testid="split-workspace-panel-toggle"]:not(.hidden):has(button) ~ *
      [data-bbdesk-desk-cell]:has(~ [data-bbdesk-cell]):not(:has(~ :not([data-bbdesk-cell], [data-split-resize-grid-boundary])))
      header > [data-testid="app-page-header-content-row"] { margin-right:2.25rem }
  `;
  document.head.append(style);
  let deskCell: HTMLElement | null = null;
  const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
  function refresh() {
    scheduled = 0;
    const navigation = nav();
    const desk = root();
    if (!navigation || !desk) return;
    const { panes } = hostLayout();
    rememberActivation(navigation, panes);
    const owned = ownedPanes(panes);
    const ids = [...owned.keys()];
    if (!previousIds || ids.length !== previousIds.length || ids.some((id, i) => previousIds?.[i] !== id)) {
      previousIds = ids;
      onApps(ids);
    }
    const next = new Set<HTMLElement>();
    const tracked = new Set<Element>();
    const workspace = desk.querySelector<HTMLElement>(".db-app-workspace");
    const deskWrapper = desk.closest<HTMLElement>(paneSelector)?.parentElement ?? null;
    const slots = desk.querySelectorAll<HTMLElement>("[data-bbdesk-native-slot]");
    if (workspace && slots.length && deskWrapper) {
      tracked.add(workspace);
      const bounds = workspace.getBoundingClientRect();
      const covered = !!desk.querySelector('.db-catalog-overlay, [data-launcher-overlay="true"]');
      for (const slot of Array.from(slots)) {
        const node = owned.get(slot.dataset.bbdeskNativeSlot!)?.node;
        const cell = node?.parentElement;
        if (!node || !cell?.parentElement?.hasAttribute("data-split-resize-grid-root")) continue;
        next.add(node);
        tracked.add(slot);
        cell.setAttribute("data-bbdesk-cell", "");
        node.setAttribute("data-bbdesk-slot-pane", "");
        const rect = slot.getBoundingClientRect();
        const hidden = covered || !rect.width || !rect.height || rect.right <= bounds.left || rect.left >= bounds.right;
        node.toggleAttribute("data-bbdesk-hidden", hidden);
        if (hidden) continue;
        const clip = [bounds.top - rect.top, rect.right - bounds.right, rect.bottom - bounds.bottom, bounds.left - rect.left]
          .map(value => Math.max(0, value) + "px").join(" ");
        const geometry = { x: rect.left + "px", y: rect.top + "px", w: rect.width + "px", h: rect.height + "px", clip: `inset(${clip})` };
        for (const [name, value] of Object.entries(geometry)) {
          const property = "--bbdesk-" + name;
          if (node.style.getPropertyValue(property) !== value) node.style.setProperty(property, value);
        }
      }
    }
    if (deskCell !== deskWrapper || !next.size) {
      deskCell?.removeAttribute("data-bbdesk-desk-cell");
      deskCell?.style.removeProperty("--bbdesk-grow");
    }
    deskCell = next.size ? deskWrapper : null;
    if (deskCell) {
      let grow = Number(deskCell.style.flexGrow) || 1;
      for (const node of next) {
        const cell = node.parentElement;
        if (cell?.parentElement === deskCell.parentElement) grow += Number(cell?.style.flexGrow) || 1;
      }
      deskCell.style.setProperty("--bbdesk-grow", String(grow));
      deskCell.setAttribute("data-bbdesk-desk-cell", "");
    }
    const pending = placement && owned.get(placement.id);
    if (pending && next.has(pending.node)) placement?.finish();
    for (const node of attached) if (!next.has(node)) resetHostPane(node);
    attached.clear();
    next.forEach(node => attached.add(node));
    for (const el of observed) if (!tracked.has(el)) resize?.unobserve(el);
    tracked.forEach(el => { if (!observed.has(el)) resize?.observe(el); });
    observed.clear();
    tracked.forEach(el => observed.add(el));
  }
  function schedule() {
    if (!disposed && !scheduled) scheduled = window.requestAnimationFrame(refresh);
  }
  const watched = paneSelector + ", [data-bbdesk-native-slot], .db-catalog-overlay";
  const observer = new MutationObserver(records => {
    if (records.some(r => r.type === "attributes" || [...Array.from(r.addedNodes), ...Array.from(r.removedNodes)].some(n =>
      n instanceof Element && (n.matches(watched) || n.querySelector(watched))))) schedule();
  });
  observer.observe(document.body, { childList: true, subtree: true, attributes: true,
    attributeFilter: ["data-focused", "data-split-pane-id", "hidden", "data-launcher-overlay"] });
  document.addEventListener("scroll", schedule, true);
  window.addEventListener("resize", schedule);
  schedule();
  return { refresh: schedule, dispose() {
    disposed = true;
    observer.disconnect();
    resize?.disconnect();
    document.removeEventListener("scroll", schedule, true);
    window.removeEventListener("resize", schedule);
    window.cancelAnimationFrame(scheduled);
    attached.forEach(resetHostPane);
    deskCell?.removeAttribute("data-bbdesk-desk-cell");
    deskCell?.style.removeProperty("--bbdesk-grow");
    style.remove();
  } };
}
