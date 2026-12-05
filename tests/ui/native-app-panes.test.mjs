import { test, waitFor, fireEvent } from "../helpers/dom.mjs";
import { mount } from "../helpers/dashboard.mjs";
import { item } from "../helpers/factories.mjs";
import assert from "node:assert/strict";
import { appPaneEngine, observeHostApps, openHostApp, releaseHostApp } from "../../native-app-panes.ts";

test("BB 0.51 selects host panes, including prerelease builds", () => {
  assert.equal(appPaneEngine("0.50.1"), "frame");
  assert.equal(appPaneEngine("0.51.0-rc.1"), "host");
  assert.equal(appPaneEngine("1.0.0"), "host");
  assert.equal(appPaneEngine("unknown"), null);
});

test("by default the main launcher opens beside BBDesk and the adjacent button opens a BBDesk column on the legacy host", async () => {
  const slot = mount({ language: "en", launcher: [item] });
  fireEvent.click(await slot.findByRole("button", { name: item.label, exact: true }));
  assert.equal(slot.navigation.inspection.sidebarNavigationCalls.at(-1).target, "split");
  fireEvent.click(slot.getByRole("button", { name: `Open ${item.label} alongside` }));
  await waitFor(() => assert.ok(slot.container.querySelector(".db-app-column > iframe")));
  assert.equal(slot.navigation.inspection.sidebarNavigationCalls.length, 1);
});

test("a saved internal layout uses the host launcher on BB 0.51 and refuses a ninth pane", async () => {
  window.requestAnimationFrame = fn => window.setTimeout(fn, 0);
  window.cancelAnimationFrame = id => window.clearTimeout(id);
  window.localStorage.setItem("bb-dashboard:application-mode:v1", JSON.stringify("accordion"));
  window.localStorage.setItem("bb-dashboard:app-split-layout:v1", JSON.stringify({ appIds: [item.id] }));
  const slot = mount({ language: "en", launcher: [item], sdk: { system: { version: async () => ({ currentVersion: "0.51.0" }) } } });
  const open = await slot.findByRole("button", { name: `Open ${item.label} alongside` });
  assert.equal(slot.container.querySelector("iframe[data-bbdesk-app]"), null);
  const full = document.body.appendChild(document.createElement("div"));
  try {
    for (let i = 0; i < 8; i++) full.appendChild(document.createElement("div")).dataset.splitPaneId = String(i);
    fireEvent.click(slot.getByRole("button", { name: item.label, exact: true }));
    await slot.findByText(/All eight BB panes are open/);
    fireEvent.click(open);
    await slot.findByText(/All eight BB panes are open/);
    assert.equal(slot.navigation.inspection.sidebarNavigationCalls.length, 0);
  } finally { full.remove(); }
});

test("native apps occupy BBDesk slots, keep their input and release their host panes", async () => {
  window.requestAnimationFrame = fn => window.setTimeout(fn, 0);
  window.cancelAnimationFrame = id => window.clearTimeout(id);
  const items = ["first", "second", "third"].map(name => ({
    ...item, id: "sample/" + name, label: name, pluginId: "sample",
    action: { kind: "open-plugin-panel", pluginId: "sample", panelId: name },
  }));
  const grid = document.createElement("div");
  grid.dataset.splitResizeGridRoot = "";
  document.body.append(grid);
  const state = [];
  const calls = [];
  const nav = { items, activeItemId: null, actions: { activate(id) { calls.push(id); } } };
  function add(id, content) {
    const cell = grid.appendChild(document.createElement("div"));
    cell.style.flex = "0.2 1 0px";
    const pane = cell.appendChild(document.createElement("div"));
    pane.dataset.splitPaneId = id;
    pane.tabIndex = -1;
    state.push({ type: "pane", paneId: id, content });
    window.sessionStorage.setItem("bb.splitLayout", JSON.stringify({ version: 1, layout: { root: { children: state } } }));
    return pane;
  }
  function focus(pane, item, path) {
    for (const p of grid.querySelectorAll("[data-split-pane-id]")) p.dataset.focused = String(p === pane);
    nav.activeItemId = item.id;
    window.history.replaceState(null, "", "/plugins/sample/" + path);
    pane.focus();
  }
  const desk = document.createElement("div");
  const workspace = desk.appendChild(document.createElement("div"));
  workspace.className = "db-app-workspace";
  workspace.getBoundingClientRect = () => ({ top: 100, left: 200, bottom: 700, right: 1200 });
  for (const [i, panel] of items.slice(0, 2).entries()) {
    const slot = workspace.appendChild(document.createElement("div"));
    slot.dataset.bbdeskNativeSlot = panel.id;
    slot.getBoundingClientRect = () => ({ top: 150, left: 400 + i * 300, bottom: 700,
      right: 700 + i * 300, width: 300, height: slot.hidden ? 0 : 550 });
  }
  let managed;
  const observe = () => observeHostApps(() => nav, () => desk, ids => { managed = ids; });
  let watch = observe();
  try {
    const deskPane = add("desk", { kind: "plugin-panel", pluginId: "dashboard", panelPath: "home" });
    const body = deskPane.appendChild(document.createElement("div"));
    body.dataset.testid = "plugin-panel-body";
    desk.dataset.bbPlugin = "dashboard";
    body.append(desk);
    for (const [i, panel] of items.slice(0, 2).entries()) {
      assert.equal(openHostApp(panel.id, nav, true), "opened");
      const path = "registered-" + i;
      const pane = add("pane-" + i, { kind: "plugin-panel", pluginId: "sample", panelPath: path });
      focus(pane, panel, path);
      // The focused cell must already be folded before the next animation
      // frame, including when BBDesk remounts on the first split.
      await Promise.resolve();
      assert.ok(pane.parentElement.hasAttribute("data-bbdesk-incoming"));
      assert.ok(deskPane.parentElement.hasAttribute("data-bbdesk-awaiting"));
      if (i === 0) {
        watch.dispose();
        assert.ok(pane.parentElement.hasAttribute("data-bbdesk-incoming"));
        watch = observe();
      }
      await waitFor(() => assert.match(window.sessionStorage.getItem("bb-dashboard:native-app-routes:v1") ?? "", new RegExp(path)));
    }
    await waitFor(() => assert.equal(grid.querySelectorAll("[data-bbdesk-slot-pane]").length, 2));
    assert.equal(grid.querySelector("[data-bbdesk-incoming]"), null);
    assert.deepEqual(managed, items.slice(0,2).map(i => i.id));
    const first = grid.querySelector('[data-split-pane-id="pane-0"]');
    assert.equal(first.style.getPropertyValue("--bbdesk-x"), "400px");
    const input = first.appendChild(document.createElement("input"));
    input.value = "draft";
    const slot = workspace.firstElementChild;
    slot.hidden = true;
    await waitFor(() => assert.ok(first.hasAttribute("data-bbdesk-hidden")));
    slot.hidden = false;
    await waitFor(() => assert.ok(!first.hasAttribute("data-bbdesk-hidden")));
    watch.dispose();
    assert.equal(grid.querySelector("[data-bbdesk-slot-pane]"), null);
    watch = observe();
    await waitFor(() => assert.equal(grid.querySelectorAll("[data-bbdesk-slot-pane]").length, 2));
    assert.equal(input.isConnected, true);
    assert.equal(input.value, "draft");
    for (let i = 0; i < 5; i++) add("thread-" + i, { kind: "thread" });
    assert.equal(openHostApp(items[2].id, nav, true), "full");
    assert.equal(openHostApp(items[0].id, nav, true), "opened");
    assert.deepEqual(calls, items.slice(0, 2).map(i => i.id));
    slot.hidden = true;
    await waitFor(() => assert.ok(first.hasAttribute("data-bbdesk-hidden")));
    assert.equal(openHostApp(items[0].id, nav, false), "opened");
    assert.equal(first.hasAttribute("data-bbdesk-hidden"), false);
    assert.equal(document.activeElement, first);
    assert.deepEqual(calls, items.slice(0, 2).map(i => i.id));
    watch.refresh();
    await waitFor(() => assert.ok(!first.hasAttribute("data-bbdesk-slot-pane")));
    assert.equal(input.value, "draft");
    const second = grid.querySelector('[data-split-pane-id="pane-1"]');
    assert.equal(releaseHostApp(items[1].id, true), false);
    const header = second.appendChild(document.createElement("header"));
    header.dataset.testid = "app-page-header-content-row";
    const close = header.appendChild(document.createElement("button"));
    close.appendChild(document.createElement("span")).dataset.icon = "ClosePluginPane";
    close.onclick = () => second.parentElement.remove();
    assert.equal(releaseHostApp(items[1].id, true), true);
    assert.equal(second.isConnected, false);
  } finally {
    watch.dispose();
    grid.remove();
    window.history.replaceState(null, "", "/");
  }
});
