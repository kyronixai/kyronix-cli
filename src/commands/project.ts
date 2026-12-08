import path from "node:path";
import { KyronixClient } from "../api.js";
import {
  loadConfig,
  loadProjectState,
  resolveBaseUrl,
  resolveToken,
  saveConfig,
  saveProjectState,
} from "../config.js";

export interface ProjectCreateOptions {
  name: string;
  org?: string;
  description?: string;
  baseUrl?: string;
  token?: string;
  cwd?: string;
}

export async function runProjectCreate(options: ProjectCreateOptions): Promise<{
  id: string;
  name: string;
  organizationId: string;
}> {
  const name = options.name.trim();
  if (!name) {
    throw new Error("Project name is required: kyronix project create <name>");
  }

  const config = await loadConfig();
  const token = resolveToken(config, options.token);
  if (!token) {
    throw new Error("Not authenticated. Run `kyronix login` or set KYRONIX_TOKEN.");
  }

  const baseUrl = resolveBaseUrl(config, options.baseUrl);
  const client = new KyronixClient(baseUrl, token);

  let organizationId = options.org ?? config.defaultOrganizationId;
  if (!organizationId) {
    const orgs = await client.listOrganizations();
    if (orgs.length === 0) {
      throw new Error("No organizations found for your account. Pass --org <organizationId>.");
    }
    organizationId = orgs[0].id;
  }

  const project = await client.createProject({
    organizationId,
    name,
    description: options.description,
  });

  await saveConfig({
    ...config,
    defaultOrganizationId: project.organizationId,
    defaultProjectId: project.id,
  });

  const cwd = path.resolve(options.cwd ?? process.cwd());
  const state = await loadProjectState(cwd);
  if (Object.keys(state).length > 0) {
    await saveProjectState(cwd, {
      ...state,
      projectId: project.id,
      organizationId: project.organizationId,
    });
  }

  console.log(`Project created: ${project.name}`);
  console.log(`Project ID: ${project.id}`);
  console.log(`Organization ID: ${project.organizationId}`);

  return {
    id: project.id,
    name: project.name,
    organizationId: project.organizationId,
  };
}
