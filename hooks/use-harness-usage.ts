import { useEffect, useState } from "react";
import { useRpc, useSdk } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../contracts";
import type { HarnessUsage, HarnessUsageRange } from "../harness-usage";
import { harnessPeriod, harnessProviderId, harnessView, type HarnessView } from "../harness-usage-view";

const refreshInterval = 5 * 60_000;

type ProviderRecord = { id: string; logoUrl?: string | null; icon?: { glyph: string } | null };
type State = {
  installed: boolean; provider: ProviderRecord | null; latest: HarnessUsage | null; lastOk: HarnessUsage | null;
  failed: boolean; range: HarnessUsageRange | null; lastSuccess: number | null;
};

/**
 * Loads BB Harness usage for the dock while it is visible: on show, then every
 * five minutes while the page is visible. A failed refresh keeps the last
 * successful response. Independent of provider quota loading.
 */
export function useHarnessUsage(visible: boolean): { view: HarnessView; provider: ProviderRecord; lastSuccess: number | null } {
  const sdk = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const [state, setState] = useState<State>({
    installed: false, provider: null, latest: null, lastOk: null, failed: false, range: null, lastSuccess: null,
  });
  useEffect(() => {
    if (!visible) return;
    let live = true;
    let pending = false;
    let timer: number | undefined;
    let installed = false;
    // Without Harness and its database there is nothing to poll for.
    let idle = false;
    Promise.resolve().then(() => sdk.providers.list()).then(providers => {
      const harness = providers.find(provider => provider.id === harnessProviderId);
      if (!live) return;
      installed = Boolean(harness);
      setState(previous => ({ ...previous, installed, provider: harness ?? null }));
      if (installed && idle) { idle = false; void refresh(); }
    }, () => { /* Unknown installation: the database response decides visibility. */ });
    const refresh = async () => {
      if (pending || document.visibilityState !== "visible") return;
      pending = true;
      const range = harnessPeriod(Date.now());
      let absent = true;
      try {
        const usage = await rpc.call("harness_usage_v1", range);
        absent = usage.status === "no_database";
        if (!live) return;
        setState(previous => usage.status === "error"
          ? { ...previous, latest: usage, failed: true }
          : { ...previous, latest: usage, failed: false, range,
            lastOk: usage.status === "ok" ? usage : previous.lastOk,
            lastSuccess: usage.status === "ok" ? usage.generatedAt : previous.lastSuccess });
      } catch {
        if (live) setState(previous => ({ ...previous, failed: true }));
      } finally {
        pending = false;
        idle = absent && !installed;
        if (live && !idle) timer = window.setTimeout(refresh, refreshInterval);
      }
    };
    const visibilityChanged = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      live = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [sdk, rpc, visible]);
  const view = harnessView({ installed: state.installed, latest: state.latest, lastOk: state.lastOk, failed: state.failed, range: state.range });
  return { view, provider: state.provider ?? { id: harnessProviderId }, lastSuccess: state.lastSuccess };
}
