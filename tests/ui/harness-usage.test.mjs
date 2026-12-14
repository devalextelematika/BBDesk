import assert from "node:assert/strict";
import { dom, test, within, fireEvent, waitFor } from "../helpers/dom.mjs";
import { mount } from "../helpers/dashboard.mjs";

const model = (modelId, totalTokens, changes = {}) => ({ modelId, calls: 1, totalTokens, cacheReadTokens: 0, costUsd: null, costEstimated: true, ...changes });
const usage = {
  status: "ok", generatedAt: Date.UTC(2026, 11, 11, 12), historyStartsAt: Date.UTC(2026, 10, 1),
  providers: [
    { providerId: "anthropic", totalTokens: 42310, cacheReadTokens: 30000, costUsd: 0.13, costEstimated: false,
      models: [model("claude-sonnet-5-5", 42310, { cacheReadTokens: 30000, costUsd: 0.13, costEstimated: false })] },
    { providerId: "openai", totalTokens: 24748, cacheReadTokens: 0, costUsd: 0.037, costEstimated: true,
      models: [model("gpt-6.2-sol", 18608, { costUsd: 0.037 }), model("gpt-6.2-mini", 6140)] },
  ],
};
const codex = { machines: [{ id: "host", displayName: "Local machine", status: "connected", error: null, providers: [
  { id: "codex", providerId: "codex", displayName: "Codex", accountLabel: null, logoUrl: null, icon: null,
    usage: { status: "ok", windows: [{ label: "Weekly limit", usedPercent: 40, resetsAt: null }] } },
] }] };

function setup(context, { installed = true, harness = () => usage, quotas = () => codex } = {}) {
  context.mock.getter(Object.getPrototypeOf(document), "visibilityState", () => "visible");
  // Each scenario starts collapsed; expanding is remembered across mounts.
  dom.window.localStorage.removeItem("bb-dashboard:provider-usage-open:v1");
  const harnessRequests = [];
  const sdk = {
    plugins: { callRpc: async args => args.outputSchema.parse(await quotas(args)) },
    providers: { list: async () => installed ? [{ id: "bb-harness", logoUrl: null, icon: null }] : [] },
  };
  const rpcOverrides = { harness_usage_v1: async range => { harnessRequests.push(range); return harness(range); } };
  return { sdk, rpcOverrides, harnessRequests };
}

test("Harness appears as a token count, a summary row and a provider/model list", async context => {
  const { sdk, rpcOverrides, harnessRequests } = setup(context);
  const slot = mount({ language: "en", sdk, rpcOverrides });
  const dock = within(slot.getByRole("region", { name: "Provider quotas" }));
  const compact = await dock.findByRole("button", { name: /Codex: 40% used.*BB Harness: 67,058 tokens in the last 7 days on this computer/ });
  await waitFor(() => assert.equal(compact.querySelector(".db-harness-chip").textContent, "67.1K"));
  const [range] = harnessRequests;
  assert.ok(range.to - range.from > 6 * 86_400_000 && range.to - range.from <= 7 * 86_400_000);

  fireEvent.click(compact);
  const content = document.querySelector(".db-quota-content");
  const rows = [...content.querySelectorAll(":scope > .db-quota-summary")];
  assert.equal(rows.length, 2);
  assert.match(rows[1].textContent, /Harness · 7 d67,058/);
  assert.match(rows[1].textContent, /≈ \$0\.167 · mostly claude-sonnet-5-5/);
  fireEvent.click(rows[1]);
  assert.ok(dock.getByRole("button", { name: "BB Harness", pressed: true }));
  fireEvent.click(dock.getByRole("button", { name: "All" }));

  fireEvent.click(dock.getByRole("button", { name: "BB Harness", pressed: false }));
  assert.ok(dock.getByRole("button", { name: "BB Harness", pressed: true }));
  assert.ok(dock.getByText("This computer · last 7 days"));
  assert.deepEqual([...content.querySelectorAll(".db-harness-provider-head strong")].map(node => node.textContent), ["Anthropic", "OpenAI"]);
  const models = [...content.querySelectorAll(".db-harness-model")].map(node => [...node.children].map(child => child.textContent));
  assert.deepEqual(models, [["claude-sonnet-5-5", "42,310", "$0.13"], ["gpt-6.2-sol", "18,608", "≈ $0.037"], ["gpt-6.2-mini", "6,140", "No data"]]);
  assert.match(content.textContent, /From cache: 45%/);
  assert.equal(content.querySelector("[data-history]"), null);

  await slot.setLanguage("ru");
  assert.ok(dock.getByText("Этот компьютер · последние 7 дней"));
  assert.ok(dock.getByText("Нет данных"));
  fireEvent.click(dock.getByRole("button", { name: "Все" }));
  assert.match(content.textContent, /чаще всего claude-sonnet-5-5/);
  slot.lifecycle.unmount();
});

test("a Harness failure does not hide quotas, and a quota failure does not hide Harness", async context => {
  const failing = setup(context, { harness: () => { throw new Error("offline"); } });
  const first = mount({ language: "en", sdk: failing.sdk, rpcOverrides: failing.rpcOverrides });
  const dock = within(first.getByRole("region", { name: "Provider quotas" }));
  const compact = await dock.findByRole("button", { name: /Codex: 40% used.*BB Harness: Could not read Harness usage/ });
  fireEvent.click(compact);
  fireEvent.click(dock.getByRole("button", { name: "BB Harness" }));
  assert.ok(dock.getByText("Could not read Harness usage."));
  first.lifecycle.unmount();

  const quotaFailure = setup(context, { quotas: () => { throw new Error("quota offline"); } });
  const second = mount({ language: "en", sdk: quotaFailure.sdk, rpcOverrides: quotaFailure.rpcOverrides });
  const secondDock = within(second.getByRole("region", { name: "Provider quotas" }));
  await secondDock.findByRole("button", { name: /BB Harness: 67,058 tokens/ });
  second.lifecycle.unmount();
});

test("database states are shown in the Harness group", async context => {
  const cases = [
    [{ status: "no_database", generatedAt: 1, historyStartsAt: null, providers: [] }, "No Harness database on this computer."],
    [{ status: "unsupported_schema", generatedAt: 1, historyStartsAt: null, providers: [] }, "This Harness database version is not supported. Update BBDesk."],
    [{ status: "ok", generatedAt: 1, historyStartsAt: null, providers: [] }, "No calls through Harness in the last 7 days."],
  ];
  for (const [response, text] of cases) {
    const { sdk, rpcOverrides } = setup(context, { harness: () => response });
    const slot = mount({ language: "en", sdk, rpcOverrides });
    const dock = within(slot.getByRole("region", { name: "Provider quotas" }));
    fireEvent.click(await dock.findByRole("button", { name: /^Expand provider quotas/ }));
    fireEvent.click(await dock.findByRole("button", { name: "BB Harness" }));
    await dock.findByText(text);
    slot.lifecycle.unmount();
  }
});

test("partial history is flagged next to the total", async context => {
  const recent = { ...usage, historyStartsAt: Date.now() - 86_400_000 };
  const { sdk, rpcOverrides } = setup(context, { harness: () => recent });
  const slot = mount({ language: "en", sdk, rpcOverrides });
  const dock = within(slot.getByRole("region", { name: "Provider quotas" }));
  fireEvent.click(await dock.findByRole("button", { name: /BB Harness: 67,058/ }));
  fireEvent.click(dock.getByRole("button", { name: "BB Harness" }));
  assert.match(document.querySelector("[data-history]").textContent, /^Harness history starts on .*; earlier calls are not counted\.$/);
  slot.lifecycle.unmount();
});

test("without Harness and its database the group is absent", async context => {
  const { sdk, rpcOverrides, harnessRequests } = setup(context, { installed: false,
    harness: () => ({ status: "no_database", generatedAt: 1, historyStartsAt: null, providers: [] }) });
  const slot = mount({ language: "en", sdk, rpcOverrides });
  const dock = within(slot.getByRole("region", { name: "Provider quotas" }));
  const compact = await dock.findByRole("button", { name: /Codex: 40% used/ });
  await waitFor(() => assert.equal(harnessRequests.length, 1));
  assert.doesNotMatch(compact.getAttribute("aria-label"), /Harness/);
  fireEvent.click(compact);
  assert.equal(dock.queryByRole("button", { name: "BB Harness" }), null);
  slot.lifecycle.unmount();
});

test("a hidden quota panel does not request Harness usage", async context => {
  const { sdk, rpcOverrides, harnessRequests } = setup(context);
  dom.window.localStorage.setItem("bb-dashboard:provider-usage-visible:v1", "false");
  try {
    const slot = mount({ language: "en", sdk, rpcOverrides });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(document.querySelector(".db-quota"), null);
    assert.equal(harnessRequests.length, 0);
    slot.lifecycle.unmount();
  } finally { dom.window.localStorage.removeItem("bb-dashboard:provider-usage-visible:v1"); }
});
