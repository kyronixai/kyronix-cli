import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const DEFAULT_BASE_URL = "https://api.kyronix.tech";

export interface KyronixConfig {
  baseUrl?: string;
  token?: string;
  user?: {
    id?: string;
    email?: string;
    name?: string;
  };
  defaultOrganizationId?: string;
  defaultProjectId?: string;
}

export interface ProjectLinkState {
  agentId?: string;
  agentRecordId?: string;
  projectId?: string;
  organizationId?: string;
  lastDeployedAt?: string;
}

export function getConfigPath(): string {
  if (process.env.KYRONIX_CONFIG_PATH) {
    return path.resolve(process.env.KYRONIX_CONFIG_PATH);
  }
  return path.join(os.homedir(), ".kyronix", "config.json");
}

export async function loadConfig(): Promise<KyronixConfig> {
  const configPath = getConfigPath();
  try {
    const raw = await fs.readFile(configPath, "utf8");
    const parsed = JSON.parse(raw) as KyronixConfig;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return {};
    }
    throw err;
  }
}

export async function saveConfig(config: KyronixConfig): Promise<void> {
  const configPath = getConfigPath();
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, JSON.stringify(config, null, 2) + "\n", {
    encoding: "utf8",
    mode: 0o600,
  });
}

export function resolveBaseUrl(config: KyronixConfig, override?: string): string {
  const raw = override ?? process.env.KYRONIX_BASE_URL ?? config.baseUrl ?? DEFAULT_BASE_URL;
  return raw.replace(/\/+$/, "");
}

export function resolveToken(config: KyronixConfig, override?: string): string | undefined {
  return override ?? process.env.KYRONIX_TOKEN ?? config.token;
}

export function getProjectStatePath(cwd: string): string {
  return path.join(cwd, ".kyronix.json");
}

export async function loadProjectState(cwd: string): Promise<ProjectLinkState> {
  const statePath = getProjectStatePath(cwd);
  try {
    const raw = await fs.readFile(statePath, "utf8");
    const parsed = JSON.parse(raw) as ProjectLinkState;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return {};
    }
    throw err;
  }
}

export async function saveProjectState(cwd: string, state: ProjectLinkState): Promise<void> {
  const statePath = getProjectStatePath(cwd);
  await fs.writeFile(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
}
