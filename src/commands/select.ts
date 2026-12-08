import { stdin as input, stdout as output } from "node:process";
import readline from "node:readline/promises";
import type { KyronixClient } from "../api.js";

export async function promptSelection<T extends { id: string; name: string }>(
  label: string,
  items: T[],
  preferredId?: string,
): Promise<T> {
  const defaultIdx = Math.max(
    0,
    preferredId ? items.findIndex((item) => item.id === preferredId) : 0,
  );
  console.log(`\nSelect ${label}:`);
  items.forEach((item, idx) => {
    const marker = idx === defaultIdx ? "*" : " ";
    console.log(`  ${marker} ${idx + 1}) ${item.name} (${item.id})`);
  });

  const rl = readline.createInterface({ input, output });
  try {
    const answer = (
      await rl.question(`Enter ${label} number [${defaultIdx + 1}]: `)
    ).trim();
    if (!answer) {
      return items[defaultIdx];
    }
    const choice = Number.parseInt(answer, 10);
    if (Number.isNaN(choice) || choice < 1 || choice > items.length) {
      throw new Error(`Invalid selection '${answer}'. Expected 1-${items.length}.`);
    }
    return items[choice - 1];
  } finally {
    rl.close();
  }
}

export async function selectOrganization(
  client: KyronixClient,
  opts: { org?: string; preferredOrgId?: string; yes?: boolean },
): Promise<{ id: string; name: string }> {
  if (opts.org) {
    return { id: opts.org, name: opts.org };
  }

  const orgs = await client.listOrganizations();
  if (orgs.length === 0) {
    throw new Error("No organizations found for your account.");
  }

  if (opts.yes) {
    return (
      (opts.preferredOrgId && orgs.find((o) => o.id === opts.preferredOrgId)) || orgs[0]
    );
  }

  return promptSelection("an organization", orgs, opts.preferredOrgId);
}

export async function selectProject(
  client: KyronixClient,
  organizationId: string,
  opts: { project?: string; preferredProjectId?: string; yes?: boolean },
): Promise<{ id: string; name: string }> {
  if (opts.project) {
    return { id: opts.project, name: opts.project };
  }

  const projects = await client.listProjectsByOrganization(organizationId);
  if (projects.length === 0) {
    throw new Error(
      `No projects found in organization ${organizationId}. Run 'kyronix project create <name>' first.`,
    );
  }

  if (opts.yes) {
    return (
      (opts.preferredProjectId && projects.find((p) => p.id === opts.preferredProjectId)) ||
      projects[0]
    );
  }

  return promptSelection("a project", projects, opts.preferredProjectId);
}
