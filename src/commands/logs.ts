import path from "node:path";
import { KyronixClient, type ListTracesResponse, type SessionTrace } from "../api.js";
import {
  loadConfig,
  loadProjectState,
  resolveBaseUrl,
  resolveToken,
} from "../config.js";
import { selectOrganization, selectProject } from "./select.js";

export interface LogsOptions {
  cwd?: string;
  project?: string;
  org?: string;
  session?: string;
  status?: string;
  page?: number;
  limit?: number;
  json?: boolean;
  yes?: boolean;
  baseUrl?: string;
  token?: string;
}

function formatTraceSummary(trace: SessionTrace): string {
  const turns = trace.summary?.totalTurns ?? trace.turns?.length ?? 0;
  const tools = trace.summary?.toolsRun ?? 0;
  const failed = trace.summary?.failedToolsCount ?? 0;
  const tokens = trace.summary?.totalTokens ?? 0;
  const started = trace.startedAt ? new Date(trace.startedAt).toISOString() : "-";
  return `${trace.sessionId}  [${trace.status}]  agent=${trace.agentType || "-"}  turns=${turns}  tools=${tools}(err=${failed})  tokens=${tokens}  ${trace.durationMs}ms  ${started}`;
}

function printSessionDetail(trace: SessionTrace): void {
  console.log(`Session:  ${trace.sessionId}`);
  console.log(`Project:  ${trace.projectId}`);
  console.log(`Agent:    ${trace.agentType || "-"}`);
  console.log(`Status:   ${trace.status}`);
  console.log(`Duration: ${trace.durationMs}ms`);
  console.log(
    `Summary:  turns=${trace.summary?.totalTurns ?? 0}, tokens=${trace.summary?.totalTokens ?? 0}, credits=${trace.summary?.creditsUsed ?? 0}, tools=${trace.summary?.toolsRun ?? 0}, failed=${trace.summary?.failedToolsCount ?? 0}`,
  );

  const turns = trace.turns ?? [];
  if (turns.length === 0) {
    console.log("\nNo turns recorded for this session.");
    return;
  }

  console.log("\nTurns:");
  for (const turn of turns) {
    console.log(
      `  #${turn.turnIndex} [${turn.timestamp}] model=${turn.modelKml || "-"} tokens=${turn.tokens} credits=${turn.credits}`,
    );
    if (turn.prompt) {
      console.log(`    Prompt: ${turn.prompt}`);
    }
    for (const tool of turn.tools ?? []) {
      const errSuffix = tool.error ? ` error="${tool.error}"` : "";
      console.log(`    - Tool ${tool.name} [${tool.status}] (${tool.durationMs}ms)${errSuffix}`);
    }
  }
}

export async function runLogs(
  options: LogsOptions,
): Promise<ListTracesResponse | SessionTrace> {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const config = await loadConfig();
  const token = resolveToken(config, options.token);
  if (!token) {
    throw new Error("Not authenticated. Run `kyronix login` or set KYRONIX_TOKEN.");
  }

  const baseUrl = resolveBaseUrl(config, options.baseUrl);
  const client = new KyronixClient(baseUrl, token);
  const state = await loadProjectState(cwd);

  let projectId = options.project;
  if (!projectId) {
    if (options.yes && (state.projectId ?? config.defaultProjectId)) {
      projectId = state.projectId ?? config.defaultProjectId;
    } else {
      const org = await selectOrganization(client, {
        org: options.org,
        preferredOrgId: state.organizationId ?? config.defaultOrganizationId,
        yes: options.yes,
      });
      const proj = await selectProject(client, org.id, {
        preferredProjectId: state.projectId ?? config.defaultProjectId,
        yes: options.yes,
      });
      projectId = proj.id;
    }
  }

  if (!projectId) {
    throw new Error("Project ID is required. Pass --project <projectId>.");
  }

  if (options.session) {
    const trace = await client.getProjectSessionLog(projectId, options.session);
    if (options.json) {
      console.log(JSON.stringify(trace, null, 2));
    } else {
      printSessionDetail(trace);
    }
    return trace;
  }

  const res = await client.listProjectLogs(projectId, {
    status: options.status,
    page: options.page ?? 1,
    limit: options.limit ?? 20,
  });

  if (options.json) {
    console.log(JSON.stringify(res, null, 2));
    return res;
  }

  const traces = res.traces ?? [];
  console.log(`\nProject Logs (${projectId}) — showing ${traces.length} of ${res.total ?? traces.length}:`);
  if (traces.length === 0) {
    console.log("  No logs found.");
    return res;
  }
  for (const trace of traces) {
    console.log(`  ${formatTraceSummary(trace)}`);
  }
  return res;
}
