import path from "node:path";
import { stdin as input, stdout as output } from "node:process";
import readline from "node:readline/promises";
import { readAgentYamlFile, resolveToolInputs, toCreateToolInputs } from "../agentYaml.js";
import { KyronixClient } from "../api.js";
import {
  loadConfig,
  loadProjectState,
  resolveBaseUrl,
  resolveToken,
  saveProjectState,
} from "../config.js";
import { promptSelection, selectOrganization } from "./select.js";

export interface DeployOptions {
  cwd?: string;
  file?: string;
  project?: string;
  org?: string;
  baseUrl?: string;
  token?: string;
  yes?: boolean;
}

async function promptNewProjectName(orgName: string): Promise<string> {
  const rl = readline.createInterface({ input, output });
  try {
    const answer = (
      await rl.question(
        `No projects found in '${orgName}'. Enter a new project name to create one: `,
      )
    ).trim();
    if (!answer) {
      throw new Error("Deploy aborted: a project is required.");
    }
    return answer;
  } finally {
    rl.close();
  }
}

export async function runDeploy(options: DeployOptions): Promise<{
  agentId: string;
  id: string;
  action: "created" | "updated";
}> {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const agentFile = path.resolve(cwd, options.file ?? "agent.yml");

  const config = await loadConfig();
  const token = resolveToken(config, options.token);
  if (!token) {
    throw new Error("Not authenticated. Run `kyronix login` or set KYRONIX_TOKEN.");
  }

  const baseUrl = resolveBaseUrl(config, options.baseUrl);
  const client = new KyronixClient(baseUrl, token);

  const spec = await readAgentYamlFile(agentFile);
  const tools =
    spec.inbuiltTools.length > 0
      ? resolveToolInputs(spec, await client.getBuiltinToolCatalog())
      : toCreateToolInputs(spec);
  const state = await loadProjectState(cwd);

  const selectedOrg = await selectOrganization(client, {
    org: options.org,
    preferredOrgId: state.organizationId ?? config.defaultOrganizationId,
    yes: options.yes,
  });
  const organizationId = selectedOrg.id;

  let projectId = options.project;
  if (!projectId) {
    const projects = await client.listProjectsByOrganization(organizationId);
    const preferredProjectId = state.projectId ?? config.defaultProjectId;
    if (projects.length === 0) {
      if (options.yes) {
        throw new Error(
          `No projects found in organization ${organizationId}. Run 'kyronix project create <name>' first.`,
        );
      }
      const newName = await promptNewProjectName(selectedOrg.name || organizationId);
      const createdProj = await client.createProject({
        organizationId,
        name: newName,
      });
      projectId = createdProj.id;
      console.log(`Project created: ${createdProj.name} (${createdProj.id})`);
    } else if (options.yes) {
      const selected =
        (preferredProjectId && projects.find((p) => p.id === preferredProjectId)) ||
        projects[0];
      projectId = selected.id;
    } else {
      const selected = await promptSelection("a project", projects, preferredProjectId);
      projectId = selected.id;
    }
  }

  let existingId =
    state.projectId === projectId && state.agentRecordId
      ? state.agentRecordId
      : undefined;

  if (!existingId) {
    const existingAgents = await client.listCustomAgents();
    const match = existingAgents.find(
      (a) => a.name === spec.name && a.projectId === projectId,
    );
    if (match) {
      existingId = match.id;
    }
  }

  let result;
  let action: "created" | "updated";
  if (existingId) {
    result = await client.updateCustomAgent(existingId, {
      name: spec.name,
      description: spec.description,
      tools,
    });
    action = "updated";
  } else {
    result = await client.createCustomAgent({
      projectId,
      organizationId,
      name: spec.name,
      description: spec.description,
      tools,
    });
    action = "created";
  }

  await saveProjectState(cwd, {
    agentId: result.agentId,
    agentRecordId: result.id,
    projectId: result.projectId ?? projectId,
    organizationId: result.organizationId ?? organizationId,
    lastDeployedAt: new Date().toISOString(),
  });

  console.log(`\nAgent ${action}: ${result.name}`);
  console.log(`Organization ID: ${result.organizationId ?? organizationId}`);
  console.log(`Project ID: ${result.projectId ?? projectId}`);
  console.log(`Agent ID: ${result.agentId}`);
  console.log(`Record ID: ${result.id}`);
  console.log(`Tools synced: ${tools.length}`);

  return {
    agentId: result.agentId,
    id: result.id,
    action,
  };
}
