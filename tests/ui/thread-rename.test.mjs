import '../../scripts/test-loader.mjs';
import { test, fireEvent, act, waitFor } from '../helpers/dom.mjs';
import { thread, mount } from '../helpers/dashboard.mjs';
import assert from 'node:assert/strict';

const editor = slot => slot.container.querySelector(".db-thread-rename");
const headings = slot => slot.container.querySelector(".db-thread-open .db-thread-title")?.textContent;
function setup(options = {}) {
  const updates = [];
  const update = options.update ?? (async () => ({}));
  const slot = mount({ connected: true, language: "en",
    threads: [thread("a", "p1", "Alpha", { title: "Alpha", isUnread: true }), thread("b", "p1", "Beta", { title: "Beta" })],
    ...options, sdk: { threads: { update: args => { updates.push(args); return update(args); } } } });
  return { slot, updates };
}
const type = (slot, value) => fireEvent.change(editor(slot), { target: { value } });

test("double-clicking a tab edits its title; Enter saves and updates every place at once", async () => {
  const { slot, updates } = setup();
  await slot.findByTestId("bb-thread-chat");
  fireEvent.doubleClick(slot.getByRole("tab", { name: /^Alpha:/ }));
  assert.equal(document.activeElement, editor(slot));
  assert.equal(editor(slot).selectionEnd, "Alpha".length);
  type(slot, "  Renamed ");
  await act(async () => fireEvent.keyDown(editor(slot), { key: "Enter" }));
  assert.deepEqual(updates, [{ threadId: "a", title: "Renamed" }]);
  assert.equal(editor(slot), null);
  assert.equal(headings(slot), "Renamed");
  assert.equal(document.activeElement, slot.getByRole("tab", { name: /^Renamed:/ }));
});

test("Escape, blank and unchanged titles save nothing", async () => {
  const { slot, updates } = setup();
  await slot.findByTestId("bb-thread-chat");
  for (const [value, key] of [["Other", "Escape"], ["  ", "Enter"], ["Alpha", "Enter"]]) {
    fireEvent.keyDown(slot.getByRole("tab", { name: /^Alpha:/ }), { key: "F2" });
    type(slot, value);
    await act(async () => fireEvent.keyDown(editor(slot), { key }));
    assert.equal(editor(slot), null);
  }
  assert.deepEqual(updates, []);
  assert.ok(slot.getByRole("tab", { name: /^Alpha:/ }));
});

test("typing in the editor does not switch tabs and IME confirmation does not save", async () => {
  const { slot, updates } = setup();
  await slot.findByTestId("bb-thread-chat");
  fireEvent.doubleClick(slot.getByRole("tab", { name: /^Alpha:/ }));
  fireEvent.keyDown(editor(slot), { key: "ArrowRight" });
  fireEvent.keyDown(editor(slot), { key: "Home" });
  fireEvent.keyDown(editor(slot), { key: "Enter", isComposing: true });
  assert.ok(editor(slot));
  assert.equal(slot.getByTestId("bb-thread-chat").dataset.threadId, "a");
  assert.deepEqual(updates, []);
});

test("pressing elsewhere saves the title", async () => {
  const { slot, updates } = setup();
  await slot.findByTestId("bb-thread-chat");
  fireEvent.doubleClick(slot.getByRole("tab", { name: /^Alpha:/ }));
  type(slot, "Outside");
  await act(async () => fireEvent.pointerDown(document.body));
  assert.deepEqual(updates, [{ threadId: "a", title: "Outside" }]);
  assert.equal(editor(slot), null);
});

test("a failed rename restores the title and explains the failure", async () => {
  const { slot } = setup({ update: async () => { throw new Error("offline"); } });
  await slot.findByTestId("bb-thread-chat");
  fireEvent.doubleClick(slot.getByRole("tab", { name: /^Alpha:/ }));
  type(slot, "Lost");
  await act(async () => fireEvent.keyDown(editor(slot), { key: "Enter" }));
  await slot.findByText("Could not rename the thread. The previous title was restored.");
  assert.equal(headings(slot), "Alpha");
});

test("a double click on the chat title edits it without collapsing; a single click still collapses", async context => {
  const { slot } = setup();
  await slot.findByTestId("bb-thread-chat");
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const title = () => slot.container.querySelector(".db-thread-open .db-thread-title");
  fireEvent.click(title(), { detail: 1 });
  fireEvent.click(title(), { detail: 2 });
  fireEvent.doubleClick(title(), { detail: 2 });
  act(() => context.mock.timers.tick(1000));
  assert.equal(editor(slot).dataset.place, "chat");
  assert.ok(slot.getByTestId("bb-thread-chat"));
  fireEvent.keyDown(editor(slot), { key: "Escape" });
  fireEvent.click(title(), { detail: 1 });
  assert.ok(slot.queryByTestId("bb-thread-chat"));
  act(() => context.mock.timers.tick(300));
  assert.equal(slot.queryByTestId("bb-thread-chat"), null);
});

const threadActions = (thread, { requestRename }) => [{ key: "bb--core/rename", pluginId: "bb--core", group: "organize",
  action: { label: "Rename", icon: "Edit", run: async () => requestRename(thread.id) } }];
async function renameFromMenu(slot, target) {
  fireEvent.contextMenu(target);
  const item = slot.getByRole("menuitem", { name: "Rename" });
  fireEvent.pointerDown(item);
  await act(async () => fireEvent.click(item));
  await waitFor(() => assert.ok(editor(slot)));
}

test("Rename in BB's right-click menu opens the inline editor", async () => {
  const { slot, updates } = setup({ threadActions });
  await slot.findByTestId("bb-thread-chat");
  await renameFromMenu(slot, slot.getByRole("tab", { name: /^Beta:/ }));
  assert.equal(slot.getByTestId("bb-thread-chat").dataset.threadId, "a");
  type(slot, "From menu");
  await act(async () => fireEvent.keyDown(editor(slot), { key: "Enter" }));
  assert.deepEqual(updates, [{ threadId: "b", title: "From menu" }]);
});

test("a thread in the More list can be renamed and the list stays open", async () => {
  globalThis.ResizeObserver = class { constructor(run) { this.run = run; } observe() { this.run(); } disconnect() {} };
  const clientWidth = Object.getOwnPropertyDescriptor(window.Element.prototype, "clientWidth");
  Object.defineProperty(window.Element.prototype, "clientWidth", { configurable: true, get() { return this.classList.contains("db-thread-dock") ? 340 : 0; } });
  try {
    const { slot, updates } = setup({ threadActions });
    await slot.findByTestId("bb-thread-chat");
    fireEvent.click(slot.container.querySelector(".db-thread-more"));
    await renameFromMenu(slot, slot.container.querySelector(".db-thread-overflow-item > * button, .db-thread-overflow-item > button"));
    assert.equal(editor(slot).dataset.place, "overflow");
    type(slot, "Overflow");
    await act(async () => fireEvent.pointerDown(document.body));
    assert.deepEqual(updates, [{ threadId: "b", title: "Overflow" }]);
  } finally { Object.defineProperty(window.Element.prototype, "clientWidth", clientWidth); }
});

test("recent threads can be renamed", async () => {
  const { slot, updates } = setup({ hiddenIds: ["b"] });
  await slot.findByTestId("bb-thread-chat");
  fireEvent.click(slot.container.querySelector(".db-history-toggle"));
  fireEvent.doubleClick(slot.getByRole("button", { name: "Beta" }));
  assert.equal(editor(slot).dataset.place, "history");
  type(slot, "Beta 2");
  await act(async () => fireEvent.keyDown(editor(slot), { key: "Enter" }));
  assert.deepEqual(updates, [{ threadId: "b", title: "Beta 2" }]);
  assert.ok(slot.getByRole("button", { name: "Beta 2" }));
});

test("Shared pool chats and tabs can be renamed", async () => {
  window.localStorage.setItem("bb-dashboard:shared-pool:v1", JSON.stringify({ open: true, active: "a", entries: [{ projectId: "p1", threadId: "a" }], sizes: {} }));
  const { slot, updates } = setup();
  await waitFor(() => assert.ok(slot.container.querySelector("#db-shared-pool .db-thread-open")));
  fireEvent.doubleClick(slot.container.querySelector("#db-shared-pool .db-thread-open .db-thread-title"));
  type(slot, "Pool");
  await act(async () => fireEvent.keyDown(editor(slot), { key: "Enter" }));
  assert.deepEqual(updates, [{ threadId: "a", title: "Pool" }]);
  assert.match(slot.container.querySelector("#db-shared-pool [role=tab]").textContent, /Pool$/);
});
