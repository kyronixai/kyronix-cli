import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { parseAgentYaml, resolveToolInputs, toCreateToolInputs } from "../src/agentYaml.js";
import { runDeploy } from "../src/commands/deploy.js";
import { runInit } from "../src/commands/init.js";
import { runLogin } from "../src/commands/login.js";
import { runLogs } from "../src/commands/logs.js";
import { runProjectCreate } from "../src/commands/project.js";
import { loadConfig, loadProjectState } from "../src/config.js";

async function makeTempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

test("parseAgentYaml parses tools and extracts parameter names", () => {
  const yamlText = `
name: shop-assistant
description: Helps shoppers find products.
tools:
  - name: search_products
    description: Search the catalog by keyword.
    parameters:
      query:
        type: string
        required: true
      limit:
        type: number
        required: false
`;
  const spec = parseAgentYaml(yamlText);
  assert.equal(spec.name, "shop-assistant");
  assert.equal(spec.description, "Helps shoppers find products.");
  assert.equal(spec.tools.length, 1);

  const tools = toCreateToolInputs(spec);
  assert.deepEqual(tools, [
    {
      name: "search_products",
      description: "Search the catalog by keyword.",
      params: ["query", "limit"],
      disabled: false,
      isBuiltin: false,
    },
  ]);
});

test("parseAgentYaml rejects missing name", () => {
  assert.throws(() => parseAgentYaml("description: no name"), /'name' must be a non-empty string/);
});

test("runInit scaffolds TypeScript and Go projects", async () => {
  const tmp = await makeTempDir("kyronix-init-");
  try {
    const tsDir = path.join(tmp, "ts-agent");
    const tsResult = await runInit({ dir: tsDir, stack: "ts", name: "ts-shop" });
    assert.equal(tsResult.stack, "ts");
    const tsServerPkg = JSON.parse(
      await fs.readFile(path.join(tsDir, "server", "package.json"), "utf8"),
    );
    const tsClientPkg = JSON.parse(
      await fs.readFile(path.join(tsDir, "client", "package.json"), "utf8"),
    );
    assert.ok(tsServerPkg.dependencies["@kyronixai/runtime"]);
    assert.ok(tsClientPkg.dependencies["@kyronixai/executer"]);
    const webUi = await fs.readFile(path.join(tsDir, "server", "public", "index.html"), "utf8");
    assert.match(webUi, /ts-shop/);
    const gitignore = await fs.readFile(path.join(tsDir, ".gitignore"), "utf8");
    assert.match(gitignore, /^\.env$/m);

    const goDir = path.join(tmp, "go-agent");
    const goResult = await runInit({ dir: goDir, stack: "go", name: "go-shop" });
    assert.equal(goResult.stack, "go");
    const goServerMod = await fs.readFile(path.join(goDir, "server", "go.mod"), "utf8");
    const goClientMod = await fs.readFile(path.join(goDir, "client", "go.mod"), "utf8");
    assert.match(goServerMod, /github\.com\/kyronixai\/runtime-go/);
    assert.match(goClientMod, /github\.com\/kyronixai\/executor-go/);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test("parseAgentYaml & resolveToolInputs resolve inbuilt tools from catalog and custom tools", () => {
  const yamlText = `
name: studio-agent
description: Coding studio agent
tools:
  inbuilt:
    - read_file
    - terminal
  custom:
    - name: raise_pull_request
      description: Raise a GitHub PR
      parameters:
        title:
          type: string
          required: true
        base:
          type: string
`;
  const spec = parseAgentYaml(yamlText);
  assert.equal(spec.inbuiltTools.length, 2);
  assert.equal(spec.tools.length, 1);

  const catalog = [
    {
      agentSlug: "coding",
      agentName: "Coding Agent",
      tools: [
        {
          name: "read_file",
          description: "Reads a file.",
          agentSlug: "coding",
          params: ["path"],
        },
        {
          name: "terminal",
          description: "Runs a shell command.",
          agentSlug: "coding",
          params: ["command", "cwd"],
        },
      ],
    },
  ];

  const resolved = resolveToolInputs(spec, catalog);
  assert.equal(resolved.length, 3);
  assert.deepEqual(resolved[0], {
    name: "read_file",
    description: "Reads a file.",
    params: ["path"],
    disabled: false,
    isBuiltin: true,
    sourceAgent: "coding",
  });
  assert.deepEqual(resolved[1], {
    name: "terminal",
    description: "Runs a shell command.",
    params: ["command", "cwd"],
    disabled: false,
    isBuiltin: true,
    sourceAgent: "coding",
  });
  assert.deepEqual(resolved[2], {
    name: "raise_pull_request",
    description: "Raise a GitHub PR",
    params: ["title", "base"],
    disabled: false,
    isBuiltin: false,
  });

  assert.throws(
    () =>
      resolveToolInputs(
        parseAgentYaml(`name: bad\ntools:\n  inbuilt:\n    - nonexistent_tool`),
        catalog,
      ),
    /Unknown inbuilt tool 'nonexistent_tool'/,
  );
});

test("login, project create, and deploy (create + update) work against KyronixCore API", async () => {
  const tmp = await makeTempDir("kyronix-e2e-");
  const prevConfigPath = process.env.KYRONIX_CONFIG_PATH;
  const prevFetch = globalThis.fetch;
  process.env.KYRONIX_CONFIG_PATH = path.join(tmp, "config.json");

  let createdAgentCount = 0;
  let updatedAgentCount = 0;
  const baseUrl = "https://mock.kyronix.test";

  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const url = urlStr.replace(baseUrl, "");
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);

    if (headers.get("authorization") !== "Bearer test-jwt-token") {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    const body =
      typeof init?.body === "string" && init.body.length > 0
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : {};

    if (method === "GET" && url === "/auth/me") {
      return new Response(JSON.stringify({ user: { id: "user_1", email: "dev@kyronix.tech", name: "Dev" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (method === "GET" && url === "/api/organizations") {
      return new Response(JSON.stringify([{ id: "org_1", name: "Kyronix Org" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (method === "GET" && url === "/api/organizations/org_1/projects") {
      return new Response(JSON.stringify([{ id: "proj_1", organizationId: "org_1", name: "my-store" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (method === "POST" && url === "/api/projects") {
      return new Response(
        JSON.stringify({
          id: "proj_1",
          organizationId: body.organizationId ?? "org_1",
          name: body.name,
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    }
    if (method === "GET" && url === "/api/customagents") {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (method === "POST" && url === "/api/customagents") {
      createdAgentCount += 1;
      return new Response(
        JSON.stringify({
          id: "rec_123",
          agentId: "ag_generated_123",
          projectId: body.projectId,
          organizationId: body.organizationId,
          name: body.name,
          description: body.description,
          tools: body.tools,
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    }
    if (method === "PUT" && url === "/api/customagents/rec_123") {
      updatedAgentCount += 1;
      return new Response(
        JSON.stringify({
          id: "rec_123",
          agentId: "ag_generated_123",
          projectId: "proj_1",
          organizationId: "org_1",
          name: body.name,
          description: body.description,
          tools: body.tools,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (method === "GET" && url === "/api/customagents/tools/catalog") {
      return new Response(
        JSON.stringify([
          {
            agentSlug: "coding",
            agentName: "Coding Agent",
            tools: [
              {
                name: "read_file",
                description: "Reads the contents of an existing file in the project workspace.",
                agentSlug: "coding",
                params: ["path"],
              },
              {
                name: "write_file",
                description: "Creates or overwrites a file in the workspace.",
                agentSlug: "coding",
                params: ["path", "content"],
              },
              {
                name: "list_dir",
                description: "Lists files and directories in the workspace.",
                agentSlug: "coding",
                params: ["path"],
              },
              {
                name: "terminal",
                description: "Executes a shell command in the workspace.",
                agentSlug: "coding",
                params: ["command", "cwd"],
              },
            ],
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (method === "GET" && url === "/api/projects/proj_1/logs?page=1&limit=20") {
      return new Response(
        JSON.stringify({
          traces: [
            {
              id: "trace_1",
              sessionId: "sess_abc",
              projectId: "proj_1",
              userId: "user_1",
              agentType: "shop-assistant",
              status: "completed",
              startedAt: "2026-12-08T10:00:00Z",
              closedAt: "2026-12-08T10:00:02Z",
              durationMs: 2000,
              summary: {
                totalTurns: 1,
                totalTokens: 120,
                creditsUsed: 0.01,
                toolsRun: 1,
                failedToolsCount: 0,
              },
            },
          ],
          total: 1,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (method === "GET" && url === "/api/projects/proj_1/logs/sess_abc") {
      return new Response(
        JSON.stringify({
          id: "trace_1",
          sessionId: "sess_abc",
          projectId: "proj_1",
          userId: "user_1",
          agentType: "shop-assistant",
          status: "completed",
          startedAt: "2026-12-08T10:00:00Z",
          closedAt: "2026-12-08T10:00:02Z",
          durationMs: 2000,
          summary: {
            totalTurns: 1,
            totalTokens: 120,
            creditsUsed: 0.01,
            toolsRun: 1,
            failedToolsCount: 0,
          },
          turns: [
            {
              turnIndex: 0,
              timestamp: "2026-12-08T10:00:00Z",
              prompt: "Find shoes",
              modelKml: "groq/llama",
              tokens: 120,
              credits: 0.01,
              tools: [
                {
                  name: "search_products",
                  status: "success",
                  durationMs: 45,
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    return new Response(JSON.stringify({ error: "not found" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    await runLogin({ token: "test-jwt-token", baseUrl, noBrowser: true });
    const cfg = await loadConfig();
    assert.equal(cfg.token, "test-jwt-token");
    assert.equal(cfg.baseUrl, baseUrl);
    assert.equal(cfg.user?.email, "dev@kyronix.tech");

    const projectDir = path.join(tmp, "my-agent");
    await runInit({ dir: projectDir, stack: "ts", name: "shop-assistant" });

    const proj = await runProjectCreate({ name: "my-store", cwd: projectDir });
    assert.equal(proj.id, "proj_1");

    const firstDeploy = await runDeploy({ cwd: projectDir, yes: true });
    assert.equal(firstDeploy.action, "created");
    assert.equal(firstDeploy.agentId, "ag_generated_123");
    assert.equal(createdAgentCount, 1);

    const state = await loadProjectState(projectDir);
    assert.equal(state.agentId, "ag_generated_123");
    assert.equal(state.agentRecordId, "rec_123");
    assert.equal(state.projectId, "proj_1");

    const secondDeploy = await runDeploy({ cwd: projectDir, yes: true });
    assert.equal(secondDeploy.action, "updated");
    assert.equal(updatedAgentCount, 1);

    const logsList = await runLogs({ cwd: projectDir, yes: true });
    assert.ok("traces" in logsList);
    assert.equal(logsList.total, 1);
    assert.equal(logsList.traces[0].sessionId, "sess_abc");

    const singleTrace = await runLogs({ cwd: projectDir, session: "sess_abc", yes: true });
    assert.ok("sessionId" in singleTrace);
    assert.equal(singleTrace.turns?.length, 1);
    assert.equal(singleTrace.turns?.[0].tools?.[0].name, "search_products");
  } finally {
    globalThis.fetch = prevFetch;
    if (prevConfigPath === undefined) {
      delete process.env.KYRONIX_CONFIG_PATH;
    } else {
      process.env.KYRONIX_CONFIG_PATH = prevConfigPath;
    }
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test("parseAgentYaml & resolveToolInputs resolve inbuilt tools from catalog and custom tools", () => {
  const yamlText = `
name: studio-agent
description: Coding studio agent
tools:
  inbuilt:
    - read_file
    - terminal
  custom:
    - name: raise_pull_request
      description: Raise a GitHub PR
      parameters:
        title:
          type: string
          required: true
        base:
          type: string
`;
  const spec = parseAgentYaml(yamlText);
  assert.equal(spec.inbuiltTools.length, 2);
  assert.equal(spec.tools.length, 1);

  const catalog = [
    {
      agentSlug: "coding",
      agentName: "Coding Agent",
      tools: [
        {
          name: "read_file",
          description: "Reads a file.",
          agentSlug: "coding",
          params: ["path"],
        },
        {
          name: "terminal",
          description: "Runs a shell command.",
          agentSlug: "coding",
          params: ["command", "cwd"],
        },
      ],
    },
  ];

  const resolved = resolveToolInputs(spec, catalog);
  assert.equal(resolved.length, 3);
  assert.deepEqual(resolved[0], {
    name: "read_file",
    description: "Reads a file.",
    params: ["path"],
    disabled: false,
    isBuiltin: true,
    sourceAgent: "coding",
  });
  assert.deepEqual(resolved[1], {
    name: "terminal",
    description: "Runs a shell command.",
    params: ["command", "cwd"],
    disabled: false,
    isBuiltin: true,
    sourceAgent: "coding",
  });
  assert.deepEqual(resolved[2], {
    name: "raise_pull_request",
    description: "Raise a GitHub PR",
    params: ["title", "base"],
    disabled: false,
    isBuiltin: false,
  });

  assert.throws(
    () =>
      resolveToolInputs(
        parseAgentYaml(`name: bad\ntools:\n  inbuilt:\n    - nonexistent_tool`),
        catalog,
      ),
    /Unknown inbuilt tool 'nonexistent_tool'/,
  );
});
