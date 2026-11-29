import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime, useRealtimeConnectionState, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../contracts";
import type { ResultSummary } from "../results-contract";

export function useDashboardResults() {
  const rpc = useRpc<typeof rpcContract>();
  const connection = useRealtimeConnectionState();
  const [items, setItems] = useState<ResultSummary[]>([]);
  const [error, setError] = useState(false);
  const lifecycle = useRef({ mounted: false, running: false, again: false });
  const refresh = useCallback(async () => {
    const state = lifecycle.current;
    if (state.running) { state.again = true; return; }
    state.running = true;
    try {
      do {
        state.again = false;
        const rows: ResultSummary[] = [];
        let offset: number | null = 0;
        do {
          const page: { items: ResultSummary[]; nextOffset: number | null } = await rpc.call("results_v1_feed", { offset, limit: 100 });
          rows.push(...page.items); offset = page.nextOffset;
        } while (offset !== null && rows.length < 20_000 && state.mounted);
        if (state.mounted) { setItems([...new Map(rows.map(row => [row.id, row])).values()]); setError(false); }
      } while (state.again && state.mounted);
    } catch { if (state.mounted) setError(true); }
    finally { state.running = false; }
  }, [rpc]);
  useEffect(() => {
    lifecycle.current = { mounted: true, running: false, again: false };
    const state = lifecycle.current; void refresh(); return () => { state.mounted = false; };
  }, [refresh]);
  useRealtime("dashboard-results-changed", refresh);
  useRealtime("dashboard-changed", refresh);
  useEffect(() => { if (connection === "connected") void refresh(); }, [connection, refresh]);
  return { rpc, items, error, refresh };
}
