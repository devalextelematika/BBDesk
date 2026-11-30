import { z } from "zod";
import { cliCommand, defineCli, type BbPluginApi } from "@get-bb/plugin-sdk";
import { resultCapabilities, resultPublishSchema } from "./results-contract";
import type { ResultsService } from "./results-service";

export function registerResultsInterfaces(bb: BbPluginApi, service: ResultsService) {
  bb.agents.registerTool({ name: "dashboard_publish", description: "Publish or replace a project result in BBDesk. Same key updates your thread's material. Content types: markdown, mermaid, table, image, artifact, webview; progress {start,current,target,unit,operation?,startedAt?,estimatedEndAt?} for measurable volume; stages {stages:[{title,state:done|current|pending}]} for an ordered plan. Maximum 128 KiB; use artifact URLs for large files. Does not send a message to other threads.", parameters: resultPublishSchema,
    async execute(input, ctx) { const scope = await service.threadSource(ctx.threadId, ctx.projectId); const row = await service.publish(scope.projectId, scope.source, input); return JSON.stringify({ id: row.id, version: row.version, key: row.key }); } });
  bb.agents.registerTool({ name: "dashboard_list", description: "List BBDesk result metadata in this project, or get one full result by id.",
    parameters: z.object({ id: z.string().optional(), offset: z.number().int().nonnegative().default(0), limit: z.number().int().min(1).max(100).default(100) }),
    async execute(input, ctx) { const scope = await service.threadSource(ctx.threadId, ctx.projectId); return JSON.stringify(input.id ? service.get(scope.projectId, input.id) : service.list({ ...input, projectId: scope.projectId })); } });
  bb.agents.registerTool({ name: "dashboard_remove", description: "Remove your thread's BBDesk publication by key. Other sources' publications are unaffected.",
    parameters: z.object({ key: resultPublishSchema.shape.key, expectedVersion: z.number().int().positive().optional() }),
    async execute(input, ctx) { const scope = await service.threadSource(ctx.threadId, ctx.projectId); return JSON.stringify(await service.remove(scope.projectId, scope.source, input.key, input.expectedVersion)); } });

  const threadOption = { type: "string" as const, description: "Publishing thread ID; defaults to the invoking BB thread" };
  bb.cli.register(defineCli({ name: "dashboard", summary: "Publish and inspect BBDesk project results", commands: {
    "results capabilities": cliCommand({ summary: "Show protocol version, supported formats and limits", async run() { return { exitCode: 0, stdout: JSON.stringify(resultCapabilities) }; } }),
    "results publish": cliCommand({ summary: "Create or replace a result owned by the invoking thread", options: {
      thread: threadOption,
      data: { type: "string", description: "Publication JSON (key, title, content, optional expectedVersion); maximum 128 KiB" },
      file: { type: "string", description: "Absolute path to publication JSON on the invoking thread's machine; maximum 128 KiB" },
    }, async run(input, ctx) {
      const threadId = input.options.thread || ctx.threadId;
      if (!threadId) throw new Error("Pass --thread <thread-id> when outside a BB thread");
      if (!!input.options.data === !!input.options.file) throw new Error("Specify exactly one of --data or --file");
      let data = input.options.data;
      if (input.options.file) {
        if (!/^(?:[a-zA-Z]:[\\/]|\/|\\\\)/.test(input.options.file)) throw new Error("--file requires an absolute path on the thread machine");
        const thread = await bb.sdk.threads.get({ threadId });
        if (!thread.environmentId) throw new Error("RESULTS_THREAD_ENVIRONMENT_REQUIRED");
        const environment = await bb.sdk.environments.get({ environmentId: thread.environmentId });
        const file = await bb.sdk.files.read({ hostId: environment.hostId, path: input.options.file, signal: ctx.signal });
        if (file.sizeBytes > resultCapabilities.maxPublicationBytes) throw new Error("RESULTS_TOO_LARGE: maximum 128 KiB");
        data = file.contentEncoding === "base64" ? Buffer.from(file.content, "base64").toString("utf8") : file.content;
      }
      const scope = await service.threadSource(threadId, ctx.projectId);
      const row = await service.publish(scope.projectId, scope.source, resultPublishSchema.parse(JSON.parse(data!)));
      return { exitCode: 0, stdout: JSON.stringify({ id: row.id, key: row.key, version: row.version }) };
    } }),
    "results list": cliCommand({ summary: "List project result metadata, 100 items per page", options: {
      thread: threadOption, project: { type: "string", description: "Project ID; defaults to the invoking project" }, offset: { type: "integer", min: 0, max: 200, default: 0, description: "Page offset, 0–200" },
    }, async run(input, ctx) {
      const projectId = input.options.project || ctx.projectId || (await service.threadSource(input.options.thread || ctx.threadId || "")).projectId;
      if (input.options.offset < 0) throw new Error("Offset must be nonnegative");
      return { exitCode: 0, stdout: JSON.stringify(service.list({ projectId, offset: input.options.offset })) };
    } }),
    "results get": cliCommand({ summary: "Read a publication", options: {
      project: { type: "string", description: "Project ID; defaults to the invoking project" }, id: { type: "string", required: true, description: "Publication ID" },
    }, async run(input, ctx) {
      const projectId = input.options.project || ctx.projectId;
      if (!projectId) throw new Error("Pass --project <project-id>");
      return { exitCode: 0, stdout: JSON.stringify(service.get(projectId, input.options.id)) };
    } }),
    "results remove": cliCommand({ summary: "Remove a publication belonging to this thread", options: {
      thread: threadOption, key: { type: "string", required: true, description: "Publication key" },
    }, async run(input, ctx) {
      const scope = await service.threadSource(input.options.thread || ctx.threadId || "", ctx.projectId);
      return { exitCode: 0, stdout: JSON.stringify(await service.remove(scope.projectId, scope.source, input.options.key)) };
    } }),
  } }));
}
