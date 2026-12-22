import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { DragEvent, ReactNode } from "react";
import {
  definePluginApp, useRealtimeConnectionState, useSdk,
  experimental_useSidebarThreads as useThreads,
  useSidebarThreadDraftIds as useDraftIds,
  experimental_usePluginId as usePluginId,
} from "@get-bb/plugin-sdk/app";
import { ApplicationWorkspace, EmbeddedLaunch, embeddedTarget } from "./components/application-workspace";
import { Catalog } from "./catalog";
import type { CatalogChange } from "./catalog-config";
import { Icon } from "./components/ui/icon";
import { ThreadIndicator, ThreadPins } from "./components/thread-indicator";
import { ThreadRenamingContext } from "./components/thread-rename";
import { LauncherList } from "./components/launcher-list";
import { ProviderUsageDock, useQuotaDock } from "./components/provider-usage-dock";
import { readStored, writeStored } from "./browser-storage";
import { orderedIndicators, ProjectTabs } from "./project-tabs";
import { sharedPoolComposer, selectionFields } from "./workspace-transitions";
import { useWorkspace } from "./hooks/use-workspace";
import { useWorkspaceSync } from "./hooks/use-workspace-sync";
import { useThreadCompletion } from "./hooks/use-thread-completion";
import { useWorkspaceActions } from "./hooks/use-workspace-actions";
import { useThreadRename } from "./hooks/use-thread-rename";
import { useAppSplit } from "./hooks/use-app-split";
import { appPaneEngine, observeHostApps, openHostApp, releaseHostApp } from "./native-app-panes";
import { useThreadDragging } from "./hooks/use-thread-dragging";
import { readThreadDrag, threadDragType, sharedPoolLimit, type PoolEntry } from "./split-layout";
import { usePanelFocus } from "./hooks/use-panel-focus";
import { useMobileComposerViewport } from "./hooks/use-mobile-composer-viewport";
import { isSubagent } from "./state";
import { useLauncherPanel } from "./launcher-panel";
import { LauncherNavigation, useLauncherNavigation } from "./launcher-navigation";
import type { DashboardConfig } from "./contracts";
import { useTranslation } from "./use-translation";
import { SmallButton } from "./components/workspace-button";
import { ProjectWorkspace } from "./components/project-workspace";
import { DashboardResults } from "./components/dashboard-results";
import { SharedPoolWorkspace } from "./components/shared-pool-workspace";
import { projectWorkspaceView, sharedPoolWorkspaceView } from "./workspace-view-models";
import { trapTab, useElementWidth } from "./dom-utils";
import "./styles.css";
import { useDashboardSnapshot } from "./hooks/use-dashboard-snapshot";
import { createWorkspaceModel, namedProject, selectActiveProject, selectProjectTabs, selectProjectWorkspace, selectPoolWorkspace, type Thread } from "./workspace-selectors";

function Empty({ children }: { children: ReactNode }) { return <div className="db-empty" role="status">{children}</div>; }
function ConnectionWarning() {
  const { t: tr } = useTranslation();
  const connection = useRealtimeConnectionState();
  const connected = connection === "connected";
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    setVisible(false);
    if (connected) return;
    const timer = setTimeout(() => setVisible(true), 3000);
    return () => clearTimeout(timer);
  }, [connected]);
  return !connected && visible ? <div className="db-warning" role="status">{tr("connectionWarning")}</div> : null;
}
const quotaVisibilityKey = "bb-dashboard:provider-usage-visible:v1";

function useDashboardHeaderSlot(frame: RefObject<HTMLDivElement | null>) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    // BB mounts the title and body separately. Find the slot in this pane.
    const body = frame.current?.closest('[data-testid="plugin-panel-body"]');
    const pane = body?.parentElement?.parentElement;
    if (!pane) return;
    const sync = () => {
      const header = body?.parentElement?.previousElementSibling;
      observer.disconnect();
      observer.observe(pane, { childList: true });
      if (header?.tagName === "HEADER") observer.observe(header, { childList: true, subtree: true });
      setSlot(header?.tagName === "HEADER" ? header.querySelector<HTMLElement>("[data-bbdesk-header-slot]") : null);
    };
    const observer = new MutationObserver(sync);
    sync();
    return () => observer.disconnect();
  }, [frame]);
  return slot;
}

function DashboardPage({ headerSlot, mobileComposing }: { headerSlot: HTMLElement | null; mobileComposing: boolean }) {
  const { t: tr, language, isLoading: languageLoading } = useTranslation();
  const launcherPanel = useLauncherPanel();
  const [showQuotaDock, setShowQuotaDock] = useState(() => readStored(quotaVisibilityKey, raw => raw !== false, true));
  function changeQuotaVisibility(next: boolean) {
    setShowQuotaDock(next);
    writeStored(quotaVisibilityKey, next);
  }
  const appSplit = useAppSplit();
  const { internalSplit, applicationMode } = appSplit;
  const snapshot = useDashboardSnapshot();
  const { rpc, data, error, setError, report, refresh, applyConfig, mounted } = snapshot;
  const sdk = useSdk();
  const live = useThreads();
  const navigation = useLauncherNavigation();
  const [engine, setEngine] = useState<ReturnType<typeof appPaneEngine>>(null);
  const [versionAttempt, setVersionAttempt] = useState(0);
  const [splitNotice, setSplitNotice] = useState<"appPaneFull" | "appPanePending" | "appVersionPending" | "appCloseUnavailable" | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    async function readVersion() {
      try {
        const info = await sdk.system.version({ signal: abort.signal });
        if (!abort.signal.aborted) {
          setEngine(appPaneEngine(info.currentVersion));
          setSplitNotice(null);
        }
      } catch {
        if (!abort.signal.aborted) setSplitNotice("appVersionPending");
      }
    }
    void readVersion();
    return () => abort.abort();
  }, [sdk, versionAttempt]);
  const [hostIds, setHostIds] = useState<string[]>([]);
  const hostOptions = useRef({ navigation, appSplit });
  const hostObserver = useRef<ReturnType<typeof observeHostApps> | null>(null);
  useEffect(() => {
    hostOptions.current = { navigation, appSplit };
    hostObserver.current?.refresh();
  });
  useEffect(() => {
    if (engine !== "host") return;
    const observer = observeHostApps(() => hostOptions.current.navigation, () => launcherPanel.root.current, ids => {
      setHostIds(ids);
      if (hostOptions.current.appSplit.internalSplit) hostOptions.current.appSplit.syncHostApps(ids);
    });
    hostObserver.current = observer;
    return () => { observer.dispose(); hostObserver.current = null; };
  }, [engine]);
  const pluginId = usePluginId();
  const drafts = useDraftIds();
  const controller = useWorkspace();
  const { state: workspaceState, dispatch, getState } = controller;
  const { layouts: splitLayouts, pool: sharedPool, notice, poolLimitNotice, unplaced: unplacedPoolThreads, pendingCreated } = workspaceState;
  const { opened, historyOpened, creating } = selectionFields(workspaceState.selection);
  const threadDragging = useThreadDragging();
  const [historyProject, setHistoryProject] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const quotaDock = useQuotaDock(showQuotaDock && (launcherPanel.open || settings), tr);
  const settingsOpener = useRef<HTMLElement | null>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const historyOpener = useRef<HTMLElement | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const workspaceWidth = useElementWidth(mainRef);
  const compactWorkspace = workspaceWidth > 0 && workspaceWidth <= 680;
  usePanelFocus(historyRef, historyProject, historyOpener);
  const config = data?.config;
  const sharedPoolEnabled = config?.sharedPool !== false;
  const appPanes = (engine === "host" ? internalSplit ? hostIds : [] : appSplit.appSplit.appIds).flatMap(id => {
    const entry = config?.launcher.find(app => app.id === id);
    const icon = navigation?.items.find(item => item.id === id)?.icon;
    return entry ? [{ ...entry, icon }] : [];
  });
  const selectedThread = creating ? null : sharedPool.open ? sharedPool.active || sharedPool.entries[0]?.threadId || null : historyOpened ?? opened;
  const completionThreads = useThreadCompletion(live.threads, selectedThread, live.status === "ready");
  const { threads: namedThreads, renaming } = useThreadRename({ threads: completionThreads, sdk, root: launcherPanel.root, onError: () => setError("renameFailed") });
  const workspace = createWorkspaceModel({ threads: namedThreads, projects: live.projects, config, tracked: data?.tracked, drafts, opened });
  const { connected, runningCount, attentionCount } = workspace;
  const activeProject = selectActiveProject(workspace, workspaceState.projectId);
  const { saving, togglePin, hide, spawnProject, spawnPool } = useWorkspaceActions(controller, workspace, snapshot, sdk, tr);
  // Recover selections, drop stale columns and pins, enter the active project and
  // remember its conversation: see syncWorkspace in workspace-transitions.ts.
  useWorkspaceSync(controller, { workspace, liveReady: live.status === "ready", dataReady: !!data, poolEnabled: sharedPoolEnabled,
    selection: workspaceState.selection, projectId: workspaceState.projectId });
  const projectName = (projectId: string) => namedProject(workspace, projectId, tr);
  function addPane(id: string, target?: string, after = true) {
    if (!activeProject || !workspace.conversationsByProject.get(activeProject.id)?.has(id)) return;
    dispatch({ type: "pane.add", projectId: activeProject.id, id, history: !workspace.workingIds.has(id), target, after });
    if (compactWorkspace) setHistoryProject(null);
  }
  function eligiblePoolThread(projectId: string, threadId: string) {
    return workspace.connectedById.has(projectId) && !!workspace.conversationsByProject.get(projectId)?.has(threadId);
  }
  function showSharedPool() {
    setHistoryProject(null); setSettings(false);
    dispatch({ type: "pool.show" });
  }
  function pinPoolThread(projectId: string, threadId: string, target?: string, after = true) {
    if (eligiblePoolThread(projectId, threadId)) dispatch({ type: "pool.pin", entry: { projectId, threadId }, target, after });
  }
  function allowPoolDrop(event: DragEvent) {
    if (!Array.from(event.dataTransfer.types).includes(threadDragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }
  function dropOnPool(event: DragEvent) {
    if (!Array.from(event.dataTransfer.types).includes(threadDragType)) return;
    event.preventDefault();
    event.stopPropagation();
    const entry = readThreadDrag(event.dataTransfer);
    if (entry) pinPoolThread(entry.projectId, entry.threadId);
  }
  function openUnplacedPoolThread(entry: PoolEntry) {
    if (!workspace.connectedById.has(entry.projectId) || !workspace.projectsById.has(entry.projectId)) { setError("projectGone"); return; }
    const thread = workspace.byId.get(entry.threadId);
    if (thread && (thread.isHidden || thread.isArchived || thread.projectId !== entry.projectId || isSubagent(thread))) { setError("threadUnavailable"); return; }
    dispatch({ type: "created.open", entry: { id: entry.threadId, projectId: entry.projectId } });
    setHistoryProject(null); setSettings(false);
    setError(null);
  }
  function removePane(id: string) {
    if (!activeProject) return;
    dispatch({ type: "pane.remove", projectId: activeProject.id, id, workspace });
    if (compactWorkspace) setHistoryProject(null);
  }
  function openConversation(t: Thread) {
    if (workspace.workingIds.has(t.id)) openThread(t);
    else dispatch({ type: "conversation.open", projectId: t.projectId, id: t.id, history: true });
    if (compactWorkspace) setHistoryProject(null);
  }
  const projectTabs = selectProjectTabs(workspace, tr);
  function selectProject(id: string) {
    setHistoryProject(null);
    dispatch({ type: "project.select", projectId: id, workspace });
  }
  function openThread(t: Thread) {
    dispatch({ type: "conversation.open", projectId: t.projectId, id: t.id, history: false, enter: true });
    setSettings(false);
  }
  function createInProject(id: string) {
    setHistoryProject(null);
    dispatch({ type: "create.start", projectId: id });
  }
  function createInPool() {
    setHistoryProject(null); setSettings(false);
    dispatch({ type: "create.start", projectId: sharedPoolComposer });
  }
  function toggleThread(t: Thread) {
    if ((splitLayouts[t.projectId]?.ids.length ?? 0) > 1) { openConversation(t); return; }
    dispatch({ type: "conversation.toggle", id: t.id });
  }
  const apps = navigation?.items.filter(item => item.pluginId && item.pluginId !== pluginId) ?? [];
  function openApp(id: string, insideDesk: boolean) {
    if (!navigation) return;
    if (!engine) {
      setSplitNotice("appVersionPending");
      setVersionAttempt(n => n + 1);
      return;
    }
    setSplitNotice(null);
    const item = apps.find(app => app.id === id);
    if (engine === "host") {
      const result = openHostApp(id, navigation, insideDesk, launcherPanel.overlayOpen ? launcherPanel.close : undefined);
      if (result !== "opened") { setSplitNotice(result === "full" ? "appPaneFull" : "appPanePending"); return; }
      if (insideDesk && item?.action.kind === "open-plugin-panel") appSplit.openApp(id);
      hostObserver.current?.refresh();
      return;
    }
    if (!insideDesk || item?.action.kind !== "open-plugin-panel") {
      if (launcherPanel.overlayOpen) launcherPanel.close();
      navigation.actions.activate(id, { target: "split" });
      return;
    }
    const existing = launcherPanel.root.current?.querySelectorAll<HTMLIFrameElement>("iframe[data-bbdesk-app]");
    const pane = Array.from(existing ?? []).find(frame => frame.dataset.bbdeskApp === id);
    if (pane) {
      appSplit.setActiveApp(id);
      pane.focus();
      pane.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    } else appSplit.openApp(id);
    if (launcherPanel.overlayOpen) launcherPanel.close();
  }
  function openSettings() {
    if (!config || saving) return;
    settingsOpener.current = document.activeElement as HTMLElement | null;
    setHistoryProject(null);
    setSettings(true);
  }
  async function changeCatalog(operation: CatalogChange) {
    let next: DashboardConfig;
    try { next = await rpc.call("catalog_change", operation); }
    catch (cause) { void refresh(); throw cause; }
    if (mounted.current) {
      // The initial project can be a fallback rather than an explicit choice.
      // Persist that choice before a reorder changes which entry comes first.
      dispatch({ type: "project.retain", projectId: activeProject?.id ?? null });
      applyConfig(next);
      void refresh();
    }
    return next;
  }
  function reorder(kind: "project" | "app", id: string, targetId: string, after: boolean) {
    if (saving) return;
    changeCatalog({ type: "move", kind, id, targetId, after })
      .then(() => { if (mounted.current) dispatch({ type: "notice", value: "catalogOrderSaved" }); })
      .catch(cause => report(cause));
  }
  const pool = selectPoolWorkspace(workspace, sharedPool, workspaceState.pendingPool, activeProject?.id, tr);
  const { states: poolStates, queued: poolQueued } = pool;
  const Header = headerSlot ? "div" : "header";
  const statusNotice = <span className="db-sr" role="status">{notice && tr(notice)}</span>;
  const header = <Header className="db-header" data-in-title={headerSlot ? "" : undefined} lang={language}
    hidden={mobileComposing} style={{ visibility: languageLoading ? "hidden" : undefined }}>
    <button ref={launcherPanel.toggle} type="button" className="db-icon-btn db-launcher-toggle" title={launcherPanel.open ? tr("hideApps") : tr("showApps")} aria-label={launcherPanel.open ? tr("hideApps") : tr("showApps")} aria-expanded={launcherPanel.open} aria-controls={launcherPanel.panelId} onClick={launcherPanel.toggleOpen}><Icon name={launcherPanel.open ? "PanelLeftClose" : "PanelLeftOpen"} className="db-icon"/></button>
    <div className="db-thread-indicators" role="group" aria-label={tr("activitySummary", { working: runningCount, attention: attentionCount })}>
      {projectTabs.filter(project => project.states.length > 0).map(project =>
        <div key={project.id} className="db-indicator-group" role="group" aria-label={project.name}>
          {orderedIndicators(project.states).map(state => {
            const label = `${project.name} · ${state.title}: ${state.text}`;
            const thread = workspace.threadsByProjectId.get(project.id)!.get(state.id)!;
            return <button key={state.id} type="button" className="db-thread-indicator" data-thread-id={state.id}
              title={label} aria-label={label} aria-pressed={(sharedPool.open ? sharedPool.active : opened) === state.id}
              onClick={() => openThread(thread)}><ThreadIndicator threadId={state.id} tone={state.tone} subagent={state.subagent}/></button>;
          })}
        </div>)}
    </div>
    <SmallButton label={tr("workspaceSettings")} icon="Settings2" disabled={!data || saving} onClick={openSettings}/>
    {!headerSlot && statusNotice}
  </Header>;
  return <ThreadPins.Provider value={workspace.trackedById}><ThreadRenamingContext.Provider value={renaming}><div ref={launcherPanel.root} className={`db-root${launcherPanel.resizing ? " db-resizing" : ""}`} lang={language} aria-busy={languageLoading || undefined} style={{ ...launcherPanel.style, visibility: languageLoading ? "hidden" : undefined }} onKeyDown={event => {
    if (event.defaultPrevented) return;
    if (event.key === "Escape") {
      if (settings) { event.preventDefault(); event.stopPropagation(); setSettings(false); return; }
      if (historyProject) { event.preventDefault(); event.stopPropagation(); setHistoryProject(null); return; }
    }
    // Keep keyboard focus inside an overlaid history picker, away from the covered chat.
    if (compactWorkspace && historyProject && historyRef.current) trapTab(event, historyRef.current, 'button:not(:disabled), a[href]');
    launcherPanel.onKeyDown(event);
  }}>
    {headerSlot ? createPortal(header, headerSlot) : header}
    {headerSlot && statusNotice}
    <div className="db-layout" data-launcher-open={launcherPanel.open} data-launcher-overlay={launcherPanel.overlayOpen}>
      <div ref={launcherPanel.panel} id={launcherPanel.panelId} className="db-launcher-shell" inert={!launcherPanel.open} aria-hidden={!launcherPanel.open}>
      <aside className="db-launcher" aria-label={tr("appsPanel")}>
        {splitNotice && <div className="db-warning" role="status">{tr(splitNotice)}</div>}
        <LauncherList entries={data ? config!.launcher : null} apps={apps} applicationMode={applicationMode} tr={tr}
          onOpen={id => openApp(id, false)} onOpenAlongside={id => openApp(id, internalSplit)}
          onReorder={(id, targetId, after) => reorder("app", id, targetId, after)}/>
        {showQuotaDock && <ProviderUsageDock dock={quotaDock} tr={tr} language={language}/>}
      </aside>
      <div className="db-launcher-resize" {...launcherPanel.resizeProps}/>
      </div>
      <div className="db-launcher-backdrop" aria-hidden="true" onClick={launcherPanel.close}/>
      <ApplicationWorkspace nativeSlots={engine === "host"} panes={engine ? appPanes : []} mode={applicationMode} activeAppId={appSplit.appSplit.activeAppId}
        setActiveApp={appSplit.setActiveApp} order={appSplit.appSplit.order} weights={appSplit.appSplit.sizes}
        setOrder={appSplit.setOrder} setWeights={appSplit.setWeights} close={id => {
          if (engine === "host" && !releaseHostApp(id, true)) { setSplitNotice("appCloseUnavailable"); return; }
          appSplit.closeApp(id);
          hostObserver.current?.refresh();
        }}
        openInBB={id => {
          if (engine === "host") releaseHostApp(id, false);
          else navigation?.actions.activate(id, { target: "split" });
          appSplit.closeApp(id);
          hostObserver.current?.refresh();
        }}>
      <main ref={mainRef} className="db-main" aria-label={tr("workspace")} data-compact-workspace={compactWorkspace}>
        <div className="db-project-bar" data-shared-pool={sharedPool.open && sharedPoolEnabled || undefined}>
          {data && projectTabs.length > 0 && <ProjectTabs projects={projectTabs}
            activeId={sharedPool.open ? null : activeProject?.id ?? null} onSelect={selectProject} onCreate={createInProject}
            onReorder={(id, targetId, after) => reorder("project", id, targetId, after)}
            sharedPool={connected.length > 0 && sharedPoolEnabled ? {
              name: tr("sharedPool"), help: tr("sharedPoolHelp"), pressed: sharedPool.open,
              drop: threadDragging, states: poolStates, queued: poolQueued,
              controls: sharedPool.open ? "db-shared-pool" : undefined,
              onSelect: showSharedPool, onCreate: createInPool, onDragOver: allowPoolDrop, onDrop: dropOnPool,
            } : undefined}/>}
        </div>
        <div className="db-project-content">
        {(error || data?.syncError || live.status === "error") && <div className="db-error" role="alert"><span>{error ? tr(error) : tr("syncFailed")}</span><button type="button" className="db-button" onClick={() => void refresh()}>{tr("retry")}</button></div>}
        {sharedPool.entries.length >= sharedPoolLimit && (poolLimitNotice || creating === sharedPoolComposer) && <div className="db-warning" role="status" data-pool-full>{tr("poolFull")}</div>}
        {unplacedPoolThreads.map(entry => <div key={entry.threadId} className="db-warning" role="status" data-created-thread-id={entry.threadId}>
          <span>{tr(entry.reason === "limit" ? "poolCreatedFull" : "poolCreatedUnpinned")} · {projectName(entry.projectId)} · {workspace.byId.get(entry.threadId)?.displayTitle ?? entry.title}</span>
          <button type="button" className="db-button" onClick={() => openUnplacedPoolThread(entry)}>{tr("openCreatedThread")}</button>
        </div>)}
        <ConnectionWarning/>
        {!data || live.status === "loading" ? <Empty>{tr("loadingProjects")}</Empty> : connected.length === 0 ? <Empty><Icon name="FolderOpen" className="db-empty-icon"/><h3>{tr("chooseProjects")}</h3><p>{tr("chooseProjectsHelp")}</p></Empty> : sharedPool.open && sharedPoolEnabled ? <SharedPoolWorkspace
          model={sharedPoolWorkspaceView(pool, { active: sharedPool.active, sizes: sharedPool.sizes, creating: creating === sharedPoolComposer, saving, drafts })}
          tr={tr} drop={{ onDragOver: allowPoolDrop, onDrop: dropOnPool }}
          actions={{ create: createInPool, closeCreate: () => dispatch({ type: "create.close" }), submit: spawnPool,
            activate: id => dispatch({ type: "pool.activate", id }), remove: id => dispatch({ type: "pool.remove", id }), add: pinPoolThread,
            move: (id, targetId, after) => dispatch({ type: "pool.move", id, targetId, after }), resize: sizes => dispatch({ type: "pool.resize", sizes }) }}/>
        : connected.map(projectConfig => {
          const projectId = projectConfig.id;
          const selected = projectId === activeProject?.id ? selectProjectWorkspace(workspace, projectId, splitLayouts[projectId], { opened, historyOpened, pendingCreated }) : null;
          const model = selected ? projectWorkspaceView({ projectId, project: workspace.projectsById.get(projectId), selected, threadsById: workspace.byId, layout: splitLayouts[projectId], opened, historyOpened, creating,
            historyExpanded: historyProject === projectId, compact: compactWorkspace, dragging: threadDragging, drafts, workingIds: workspace.workingIds, saving }, tr) : null;
          return <ProjectWorkspace key={projectId} projectId={projectId} model={model} tr={tr} historyRef={historyRef}
            actions={{ create: () => createInProject(projectId), closeCreate: () => dispatch({ type: "create.close" }), submit: request => spawnProject(projectId, request),
              open: id => { const thread = selected?.rows.find(row => row.id === id) ?? selected?.history.find(row => row.id === id); if (thread) openConversation(thread); },
              activate: id => { const thread = workspace.byId.get(id); if (thread) openConversation(thread); },
              toggle: id => { const thread = workspace.byId.get(id); if (thread) toggleThread(thread); },
              hide: id => { const thread = selected?.rows.find(row => row.id === id); return thread ? hide(thread) : Promise.resolve(false); },
              add: addPane, closePane: removePane, resize: sizes => dispatch({ type: "pane.resize", projectId, sizes }), togglePin,
              history: open => { if (open) { historyOpener.current = document.activeElement as HTMLElement | null; setSettings(false); } setHistoryProject(open ? projectId : null); } }}/>
        })}
        </div>

        <DashboardResults tr={tr} projects={connected.map(project => ({ id: project.id, name: projectName(project.id) }))}/>
      </main>
      </ApplicationWorkspace>
    </div>
    {settings && config && <Catalog applicationMode={applicationMode} onApplicationMode={mode => {
      if (engine === "host" && mode === "native") hostIds.forEach(id => releaseHostApp(id, false));
      appSplit.changeApplicationMode(mode);
    }} config={config} projects={live.projects} apps={apps} appsReady={!!navigation} projectsStatus={live.status}
      quotaDock={quotaDock} showQuotaDock={showQuotaDock} onQuotaDockVisibility={changeQuotaVisibility}
      opener={settingsOpener} change={changeCatalog} onClose={() => setSettings(false)}/>}
  </div></ThreadRenamingContext.Provider></ThreadPins.Provider>;
}
function DashboardViewport() {
  const frame = useRef<HTMLDivElement>(null);
  const [mobileComposing, setMobileComposing] = useState(false);
  const headerSlot = useDashboardHeaderSlot(frame);
  useMobileComposerViewport(frame, setMobileComposing);
  const target = embeddedTarget();
  return target ? <EmbeddedLaunch id={target}/> : <div ref={frame} className="db-viewport"><DashboardPage headerSlot={headerSlot} mobileComposing={mobileComposing}/></div>;
}
function DashboardHeaderSlot() {
  return <div data-bbdesk-header-slot=""/>;
}
export default definePluginApp(app => {
  app.slots.experimental_sidebarNavigation({ id: "launcher", title: "BBDesk", placement: "rail", component: LauncherNavigation });
  app.slots.navPanel({ id: "dashboard", title: "BBDesk", icon: "dashboard/mark", path: "home", component: DashboardViewport, headerContent: DashboardHeaderSlot });
});
