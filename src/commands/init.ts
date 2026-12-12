import fs from "node:fs/promises";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

export type StackChoice = "ts" | "go";

export interface InitOptions {
  dir?: string;
  stack?: string;
  name?: string;
  force?: boolean;
}

function normalizeStack(raw: string): StackChoice {
  const v = raw.trim().toLowerCase();
  if (v === "ts" || v === "typescript" || v === "node" || v === "1") {
    return "ts";
  }
  if (v === "go" || v === "golang" || v === "2") {
    return "go";
  }
  throw new Error(`Unsupported stack '${raw}'. Choose 'ts' (TypeScript) or 'go' (Go).`);
}

function sanitizePackageName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "kyronix-agent";
}

function buildAgentYaml(agentName: string): string {
  return `name: ${agentName}
description: Helps shoppers find products, manage their cart, and check orders.
tools:
  inbuilt:
    - read_file
    - list_dir
  custom:
    - name: search_products
      description: Search the catalog by keyword.
      parameters:
        query:
          type: string
          description: Words to search for.
          required: true
`;
}

function buildEnvTemplate(): string {
  return `KYRONIX_API_KEY=
KYRONIX_AGENT_ID=
`;
}

function buildGitignore(): string {
  return `.env
.kyronix.json
node_modules/
dist/
`;
}

function buildTsPackageJson(agentName: string): string {
  return (
    JSON.stringify(
      {
        name: sanitizePackageName(agentName),
        version: "0.1.0",
        private: true,
        type: "module",
        scripts: {
          build: "tsc",
          start: "node dist/index.js",
        },
        dependencies: {
          "@kyronixai/executer": "latest",
          "@kyronixai/runtime": "latest",
        },
        devDependencies: {
          "@types/node": "^22.10.0",
          typescript: "^5.7.2",
        },
      },
      null,
      2,
    ) + "\n"
  );
}

function buildTsConfig(): string {
  return (
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          module: "NodeNext",
          moduleResolution: "NodeNext",
          outDir: "dist",
          rootDir: "src",
          strict: true,
          esModuleInterop: true,
          skipLibCheck: true,
        },
        include: ["src/**/*.ts"],
      },
      null,
      2,
    ) + "\n"
  );
}

function buildTsStarter(agentName: string): string {
  return `import "dotenv/config";

// Starter entrypoint for ${agentName}
// Install dependencies with: npm install
// Deploy tool definitions with: kyronix deploy

async function main(): Promise<void> {
  const agentId = process.env.KYRONIX_AGENT_ID;
  console.log("Kyronix TypeScript agent ready:", { agentName: "${agentName}", agentId });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
`;
}

function buildGoMod(agentName: string): string {
  const modName = sanitizePackageName(agentName);
  return `module ${modName}

go 1.22

require (
\tgithub.com/kyronixai/executor-go v0.1.0
\tgithub.com/kyronixai/runtime-go v0.1.0
)
`;
}

function buildGoMain(agentName: string): string {
  return `package main

import (
\t"fmt"
\t"os"
)

func main() {
\tagentID := os.Getenv("KYRONIX_AGENT_ID")
\tfmt.Printf("Kyronix Go agent ready: %s (agentId=%s)\\n", "${agentName}", agentID)
}
`;
}

async function writeScaffoldFile(
  filePath: string,
  content: string,
  force: boolean,
): Promise<void> {
  if (!force) {
    try {
      await fs.access(filePath);
      throw new Error(`File already exists: ${filePath} (use --force to overwrite)`);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw err;
      }
    }
  }
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, "utf8");
}

export async function runInit(options: InitOptions): Promise<{
  targetDir: string;
  stack: StackChoice;
  files: string[];
}> {
  const targetDir = path.resolve(options.dir ?? ".");
  const agentName = options.name?.trim() || path.basename(targetDir) || "my-agent";

  let stack: StackChoice;
  if (options.stack) {
    stack = normalizeStack(options.stack);
  } else {
    const rl = readline.createInterface({ input, output });
    try {
      const answer = await rl.question("Select stack (1) TypeScript or (2) Go [ts]: ");
      stack = normalizeStack(answer.trim() || "ts");
    } finally {
      rl.close();
    }
  }

  await fs.mkdir(targetDir, { recursive: true });
  const force = Boolean(options.force);
  const files: Array<{ rel: string; content: string }> = [
    { rel: "agent.yml", content: buildAgentYaml(agentName) },
    { rel: ".env", content: buildEnvTemplate() },
    { rel: ".gitignore", content: buildGitignore() },
  ];

  if (stack === "ts") {
    files.push(
      { rel: "package.json", content: buildTsPackageJson(agentName) },
      { rel: "tsconfig.json", content: buildTsConfig() },
      { rel: path.join("src", "index.ts"), content: buildTsStarter(agentName) },
    );
  } else {
    files.push(
      { rel: "go.mod", content: buildGoMod(agentName) },
      { rel: "main.go", content: buildGoMain(agentName) },
    );
  }

  const created: string[] = [];
  for (const file of files) {
    const fullPath = path.join(targetDir, file.rel);
    await writeScaffoldFile(fullPath, file.content, force);
    created.push(file.rel);
  }

  console.log(`Initialized ${stack === "ts" ? "TypeScript" : "Go"} Kyronix project in ${targetDir}`);
  for (const rel of created) {
    console.log(`  + ${rel}`);
  }
  console.log("\nNext steps:");
  console.log("  1. Review agent.yml and configure your tools");
  console.log("  2. Run `kyronix deploy` to register your agent and get an Agent ID");

  return { targetDir, stack, files: created };
}
