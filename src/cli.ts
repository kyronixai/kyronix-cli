#!/usr/bin/env node
import { createRequire } from "node:module";
import { runDeploy } from "./commands/deploy.js";
import { runInit } from "./commands/init.js";
import { runLogin } from "./commands/login.js";
import { runLogs } from "./commands/logs.js";
import { runProjectCreate } from "./commands/project.js";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version?: string };

const HELP_TEXT = `Kyronix CLI — scaffold, deploy, and manage Kyronix AI agents

Usage:
  kyronix <command> [options]

Commands:
  login                        Sign in to your Kyronix account
  init [dir]                   Initialize a new Kyronix agent project (TypeScript or Go)
  deploy                       Deploy agent.yml to Kyronix and sync tool definitions
  logs [projectId]             Fetch session logs for a project
  project create <name>        Create a new project on Kyronix

Options:
  -h, --help                   Show this help message
  -v, --version                Show CLI version
  --base-url <url>             Override Kyronix API base URL (default: https://api.kyronix.tech)
  --token <token>              Provide Kyronix auth token directly

Command Options:
  login:
    --no-browser               Do not open the browser automatically

  init [dir]:
    --stack <ts|go>            Select stack without prompting (ts or go)
    --name <agent-name>        Agent name for agent.yml (defaults to directory name)
    --force                    Overwrite existing scaffold files

  deploy:
    -f, --file <path>          Path to agent.yml (default: ./agent.yml)
    --project <projectId>      Target project ID
    --org <organizationId>     Target organization ID
    -y, --yes                  Skip interactive prompts and use defaults

  logs [projectId]:
    --project <projectId>      Target project ID (or pass as positional arg)
    --org <organizationId>     Target organization ID
    --session <sessionId>      Show detailed turns & tool logs for one session
    --status <status>          Filter logs by status
    --page <n>                 Page number (default: 1)
    --limit <n>                Max logs per page (default: 20)
    --json                     Print raw JSON output
    -y, --yes                  Skip interactive prompts and use defaults

  project create <name>:
    --org <organizationId>     Organization ID (defaults to your first/default organization)
    --description <text>       Optional project description
`;

interface ParsedArgs {
  positional: string[];
  flags: Record<string, string | boolean>;
}

function parseArgv(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      flags.help = true;
    } else if (arg === "-v" || arg === "--version") {
      flags.version = true;
    } else if (arg === "--no-browser") {
      flags.noBrowser = true;
    } else if (arg === "--force") {
      flags.force = true;
    } else if (arg === "-y" || arg === "--yes") {
      flags.yes = true;
    } else if (arg === "--json") {
      flags.json = true;
    } else if (arg === "-f" || arg === "--file") {
      flags.file = argv[++i] ?? "";
    } else if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx !== -1) {
        const key = arg.slice(2, eqIdx);
        const val = arg.slice(eqIdx + 1);
        flags[key] = val;
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("-")) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positional.push(arg);
    }
  }

  return { positional, flags };
}

function strFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const val = flags[key];
  return typeof val === "string" ? val : undefined;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const { positional, flags } = parseArgv(argv);

  if (flags.version) {
    console.log(pkg.version ?? "0.1.0");
    return;
  }

  if (flags.help || positional.length === 0) {
    console.log(HELP_TEXT);
    return;
  }

  const [cmd, subcmd, ...rest] = positional;
  const baseUrl = strFlag(flags, "base-url");
  const token = strFlag(flags, "token");

  switch (cmd) {
    case "login":
      await runLogin({
        token,
        baseUrl,
        noBrowser: Boolean(flags.noBrowser),
      });
      break;

    case "init":
      await runInit({
        dir: subcmd,
        stack: strFlag(flags, "stack"),
        name: strFlag(flags, "name"),
        force: Boolean(flags.force),
      });
      break;

    case "deploy":
      await runDeploy({
        file: strFlag(flags, "file"),
        project: strFlag(flags, "project"),
        org: strFlag(flags, "org"),
        baseUrl,
        token,
        yes: Boolean(flags.yes),
      });
      break;

    case "logs": {
      const pageStr = strFlag(flags, "page");
      const limitStr = strFlag(flags, "limit");
      await runLogs({
        project: strFlag(flags, "project") ?? subcmd,
        org: strFlag(flags, "org"),
        session: strFlag(flags, "session"),
        status: strFlag(flags, "status"),
        page: pageStr ? Number.parseInt(pageStr, 10) : undefined,
        limit: limitStr ? Number.parseInt(limitStr, 10) : undefined,
        json: Boolean(flags.json),
        yes: Boolean(flags.yes),
        baseUrl,
        token,
      });
      break;
    }

    case "project":
      if (subcmd === "create") {
        const projectName = rest[0] ?? "";
        await runProjectCreate({
          name: projectName,
          org: strFlag(flags, "org"),
          description: strFlag(flags, "description"),
          baseUrl,
          token,
        });
      } else {
        throw new Error(`Unknown project subcommand '${subcmd ?? ""}'. Expected: kyronix project create <name>`);
      }
      break;

    default:
      throw new Error(`Unknown command '${cmd}'. Run 'kyronix --help' for usage.`);
  }
}

const isEntrypoint =
  process.argv[1] &&
  (process.argv[1].endsWith("cli.js") || process.argv[1].endsWith("cli.ts"));

if (isEntrypoint) {
  main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${message}`);
    process.exit(1);
  });
}
