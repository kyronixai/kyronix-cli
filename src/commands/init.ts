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
description: Terminal coding agent with local workspace tools and WebSocket tunnel.
tools:
  inbuilt:
    - read_file
    - write_file
    - list_dir
    - terminal
  custom: []
`;
}

function buildEnvTemplate(): string {
  return `KYRONIX_API_KEY=
KYRONIX_AGENT_ID=
KYRONIX_PROVIDER=groq
KYRONIX_MODEL=llama-3.3-70b-versatile
PORT=3001
SERVER_URL=http://localhost:3001
WORKSPACE_DIR=.
`;
}

function buildGitignore(): string {
  return `.env
.kyronix.json
node_modules/
dist/
`;
}

function buildRootReadme(agentName: string, stack: StackChoice): string {
  if (stack === "ts") {
    return `# ${agentName}

Terminal coding agent + basic web UI powered by Kyronix Runtime & Executor SDKs (TypeScript).

## Structure
- \`server/\` — Kyronix Runtime backend, WebSocket tunnel (\`/ws\`), and basic Web UI (\`http://localhost:3001\`)
- \`client/\` — Kyronix Executor SDK + terminal coding agent REPL connected via WebSocket

## Quick Start
1. Fill in \`KYRONIX_API_KEY\` in \`.env\` (and optionally run \`kyronix deploy\` to set \`KYRONIX_AGENT_ID\`).
2. Start the server:
   \`\`\`bash
   cd server && npm install && npm run build && npm start
   \`\`\`
3. In a second terminal, start the client (executor + terminal chat):
   \`\`\`bash
   cd client && npm install && npm run build && npm start
   \`\`\`
4. Chat directly in the \`client\` terminal or open http://localhost:3001 in your browser.
`;
  }

  return `# ${agentName}

Terminal coding agent + basic web UI powered by Kyronix Runtime & Executor SDKs (Go).

## Structure
- \`server/\` — Kyronix Runtime backend, WebSocket tunnel (\`/ws\`), and basic Web UI (\`http://localhost:3001\`)
- \`client/\` — Kyronix Executor SDK + terminal coding agent REPL connected via WebSocket

## Quick Start
1. Fill in \`KYRONIX_API_KEY\` in \`.env\` (and optionally run \`kyronix deploy\` to set \`KYRONIX_AGENT_ID\`).
2. Start the server:
   \`\`\`bash
   cd server && go mod tidy && go run .
   \`\`\`
3. In a second terminal, start the client (executor + terminal chat):
   \`\`\`bash
   cd client && go mod tidy && go run .
   \`\`\`
4. Chat directly in the \`client\` terminal or open http://localhost:3001 in your browser.
`;
}

function buildWebUiHtml(agentName: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${agentName} — Kyronix Coding Agent</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: #fcfcfc; color: #111; }
    .wrap { max-width: 820px; margin: 0 auto; min-height: 100vh; display: flex; flex-direction: column; padding: 20px; gap: 16px; }
    header { display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #e5e5e5; padding-bottom: 12px; }
    h1 { margin: 0; font-size: 18px; font-weight: 600; }
    .status { font-family: ui-monospace, monospace; font-size: 12px; color: #666; }
    .messages { flex: 1; display: flex; flex-direction: column; gap: 12px; overflow-y: auto; }
    .msg { padding: 12px 14px; border-radius: 10px; border: 1px solid #e5e5e5; background: #fff; white-space: pre-wrap; font-size: 14px; line-height: 1.5; }
    .msg.user { align-self: flex-end; background: #111; color: #fff; border-color: #111; max-width: 80%; }
    .msg.tool { font-family: ui-monospace, monospace; font-size: 12px; background: #f6f7f9; color: #333; }
    form { display: flex; gap: 8px; border-top: 1px solid #e5e5e5; padding-top: 12px; }
    input { flex: 1; padding: 10px 12px; border: 1px solid #d4d4d4; border-radius: 8px; font-size: 14px; }
    button { padding: 10px 18px; border: 0; border-radius: 8px; background: #111; color: #fff; font-size: 14px; cursor: pointer; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>${agentName}</h1>
      <span id="status" class="status">Ready</span>
    </header>
    <div id="messages" class="messages"></div>
    <form id="chat-form">
      <input id="prompt" type="text" placeholder="Ask your coding agent to inspect or edit files..." autocomplete="off" />
      <button id="send-btn" type="submit">Send</button>
    </form>
  </div>
  <script>
    const messagesEl = document.getElementById('messages');
    const form = document.getElementById('chat-form');
    const inputEl = document.getElementById('prompt');
    const sendBtn = document.getElementById('send-btn');
    const statusEl = document.getElementById('status');
    let sessionId = '';

    function appendMsg(role, text) {
      const div = document.createElement('div');
      div.className = 'msg ' + role;
      div.textContent = text;
      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
      return div;
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = inputEl.value.trim();
      if (!text) return;
      inputEl.value = '';
      appendMsg('user', text);
      const assistantEl = appendMsg('assistant', '');
      sendBtn.disabled = true;
      statusEl.textContent = 'Running...';

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ input: text, sessionId }),
        });
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const raw = line.slice(5).trim();
            if (!raw) continue;
            const evt = JSON.parse(raw);
            if (evt.sessionId) sessionId = evt.sessionId;
            if (evt.type === 'token' && evt.token) assistantEl.textContent += evt.token;
            if (evt.type === 'tools' && Array.isArray(evt.results)) {
              for (const r of evt.results) {
                appendMsg('tool', '[tool ' + r.tool + '] ' + (r.success ? (r.output || 'ok') : ('error: ' + r.error)));
              }
            }
            if (evt.type === 'error') assistantEl.textContent += '\\n[Error: ' + evt.error + ']';
          }
        }
      } catch (err) {
        assistantEl.textContent += '\\n[Error: ' + err.message + ']';
      } finally {
        sendBtn.disabled = false;
        statusEl.textContent = 'Ready';
      }
    });
  </script>
</body>
</html>
`;
}

function buildTsServerPackageJson(agentName: string): string {
  return (
    JSON.stringify(
      {
        name: `${sanitizePackageName(agentName)}-server`,
        version: "0.1.0",
        private: true,
        type: "module",
        scripts: {
          build: "tsc",
          start: "node dist/index.js",
        },
        dependencies: {
          "@kyronixai/runtime": "latest",
          dotenv: "^16.4.7",
          ws: "^8.18.0",
        },
        devDependencies: {
          "@types/node": "^22.10.0",
          "@types/ws": "^8.5.14",
          typescript: "^5.7.2",
        },
      },
      null,
      2,
    ) + "\n"
  );
}

function buildTsClientPackageJson(agentName: string): string {
  return (
    JSON.stringify(
      {
        name: `${sanitizePackageName(agentName)}-client`,
        version: "0.1.0",
        private: true,
        type: "module",
        scripts: {
          build: "tsc",
          start: "node dist/index.js",
        },
        dependencies: {
          "@kyronixai/executer": "latest",
          dotenv: "^16.4.7",
          ws: "^8.18.0",
        },
        devDependencies: {
          "@types/node": "^22.10.0",
          "@types/ws": "^8.5.14",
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

function buildTsServerIndex(agentName: string): string {
  return `import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { WebSocketServer, type WebSocket } from "ws";
import { Kyronix } from "@kyronixai/runtime";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const port = Number(process.env.PORT || 3001);
const apiKey = process.env.KYRONIX_API_KEY || "";
const customAgentId = process.env.KYRONIX_AGENT_ID || "";
const provider = (process.env.KYRONIX_PROVIDER || "groq") as any;
const model = process.env.KYRONIX_MODEL || "llama-3.3-70b-versatile";

if (!apiKey) {
  console.error("Missing KYRONIX_API_KEY in .env");
  process.exit(1);
}

let activeExecutorWs: WebSocket | null = null;
const runtimeClient = new Kyronix({ apiKey });

const uiHtml = fs.readFileSync(path.resolve(__dirname, "../public/index.html"), "utf8");

function sendSSE(res: http.ServerResponse, payload: Record<string, unknown>): void {
  res.write(\`data: \${JSON.stringify(payload)}\\n\\n\`);
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, agent: "${agentName}", executorConnected: Boolean(activeExecutorWs) }));
    return;
  }

  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(uiHtml);
    return;
  }

  if (req.method === "POST" && req.url === "/api/chat") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const parsed = JSON.parse(body || "{}") as { input?: string; sessionId?: string };
    const userInput = (parsed.input || "").trim();
    if (!userInput) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "input is required" }));
      return;
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });

    try {
      const session = parsed.sessionId
        ? await runtimeClient.loadChat(parsed.sessionId)
        : await runtimeClient.initChat(
            customAgentId ? { customAgentId } : { agent: "coding" },
          );
      const sessionId = session.getSessionId();
      sendSSE(res, { type: "session", sessionId });

      let nextInput = userInput;
      for (let turn = 0; turn < 5; turn += 1) {
        let fullReply = "";
        const streamResp = await session.stream({
          ...(customAgentId ? { customAgentId } : { agent: "coding" }),
          provider,
          model,
          input: nextInput,
          onChunk: (token: string) => {
            fullReply += token;
            sendSSE(res, { type: "token", token });
          },
        });
        if (!fullReply && streamResp?.response) {
          fullReply = streamResp.response;
        }

        if (!activeExecutorWs || !fullReply.includes("<tool")) {
          break;
        }

        const results = await runtimeClient.executeKmlOverWs(fullReply);
        sendSSE(res, { type: "tools", results });
        if (!Array.isArray(results) || results.length === 0) {
          break;
        }

        nextInput =
          "Local tool execution results:\\n" +
          results
            .map(
              (r: any) =>
                \`<tool_result name="\${r.tool}" success="\${Boolean(r.success)}">\\n\${r.output || ""}\\n\${r.error || ""}</tool_result>\`,
            )
            .join("\\n");
      }

      sendSSE(res, { type: "done", sessionId });
    } catch (err: any) {
      sendSSE(res, { type: "error", error: err?.message || String(err) });
    } finally {
      res.end();
    }
    return;
  }

  res.writeHead(404);
  res.end("Not found");
});

const wss = new WebSocketServer({ server, path: "/ws" });
wss.on("connection", (ws) => {
  activeExecutorWs = ws;
  (runtimeClient as any).config.ws = ws;
  console.log("[server] Executor connected over WebSocket tunnel");
  ws.on("close", () => {
    if (activeExecutorWs === ws) {
      activeExecutorWs = null;
      (runtimeClient as any).config.ws = undefined;
      console.log("[server] Executor disconnected");
    }
  });
});

server.listen(port, () => {
  console.log(\`[server] ${agentName} runtime listening on http://localhost:\${port}\`);
  console.log(\`[server] WebSocket tunnel ready at ws://localhost:\${port}/ws\`);
});
`;
}

function buildTsClientIndex(agentName: string): string {
  return `import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { KyronixClient } from "@kyronixai/executer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const serverUrl = (process.env.SERVER_URL || "http://localhost:3001").replace(/\\/$/, "");
const wsUrl = serverUrl.replace(/^http/, "ws") + "/ws";

async function main(): Promise<void> {
  const executor = new KyronixClient({ wsUrl });
  console.log(\`[client] ${agentName} executor connected to \${wsUrl}\`);
  console.log(\`[client] Basic Web UI also available at \${serverUrl}\\n\`);

  const rl = readline.createInterface({ input, output });
  let sessionId = "";

  try {
    while (true) {
      const prompt = (await rl.question("you > ")).trim();
      if (!prompt) continue;
      if (prompt === "/exit" || prompt === "/quit") break;

      const res = await fetch(\`\${serverUrl}/api/chat\`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: prompt, sessionId }),
      });

      if (!res.body) {
        console.error("Empty response from server");
        continue;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      process.stdout.write("agent > ");

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const raw = line.slice(5).trim();
          if (!raw) continue;
          const evt = JSON.parse(raw) as {
            type?: string;
            sessionId?: string;
            token?: string;
            error?: string;
            results?: Array<{ tool: string; success: boolean; output?: string; error?: string }>;
          };
          if (evt.sessionId) sessionId = evt.sessionId;
          if (evt.type === "token" && evt.token) {
            process.stdout.write(evt.token);
          } else if (evt.type === "tools" && Array.isArray(evt.results)) {
            for (const r of evt.results) {
              console.log(\`\\n  [tool \${r.tool}] \${r.success ? "ok" : \`err: \${r.error}\`}\`);
            }
          } else if (evt.type === "error") {
            console.error(\`\\n[error] \${evt.error}\`);
          }
        }
      }
      process.stdout.write("\\n\\n");
    }
  } finally {
    rl.close();
    executor.close?.();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
`;
}

function buildGoServerMod(agentName: string): string {
  const modName = `${sanitizePackageName(agentName)}-server`;
  return `module ${modName}

go 1.22

require (
\tgithub.com/joho/godotenv v1.5.1
\tgithub.com/kyronixai/runtime-go v0.1.0
)
`;
}

function buildGoClientMod(agentName: string): string {
  const modName = `${sanitizePackageName(agentName)}-client`;
  return `module ${modName}

go 1.22

require (
\tgithub.com/joho/godotenv v1.5.1
\tgithub.com/kyronixai/executor-go v0.1.0
)
`;
}

function buildGoServerMain(agentName: string): string {
  return `package main

import (
\t"bufio"
\t"embed"
\t"encoding/json"
\t"fmt"
\t"log"
\t"net/http"
\t"os"
\t"strings"
\t"sync"

\t"github.com/joho/godotenv"
\t"github.com/kyronixai/runtime-go"
)

//go:embed public/index.html
var publicFS embed.FS

func main() {
\t_ = godotenv.Load("../.env")

\tapiKey := os.Getenv("KYRONIX_API_KEY")
\tif apiKey == "" {
\t\tlog.Fatal("Missing KYRONIX_API_KEY in .env")
\t}
\tcustomAgentID := os.Getenv("KYRONIX_AGENT_ID")
\tprovider := os.Getenv("KYRONIX_PROVIDER")
\tif provider == "" {
\t\tprovider = "groq"
\t}
\tmodel := os.Getenv("KYRONIX_MODEL")
\tif model == "" {
\t\tmodel = "llama-3.3-70b-versatile"
\t}
\tport := os.Getenv("PORT")
\tif port == "" {
\t\tport = "3001"
\t}

\trtClient := runtime.NewClient(runtime.Config{APIKey: apiKey})
\tvar wsMu sync.Mutex
\tvar wsActive bool

\tmux := http.NewServeMux()

\tmux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
\t\tif r.URL.Path != "/" {
\t\t\thttp.NotFound(w, r)
\t\t\treturn
\t\t}
\t\tdata, _ := publicFS.ReadFile("public/index.html")
\t\tw.Header().Set("Content-Type", "text/html; charset=utf-8")
\t\t_, _ = w.Write(data)
\t})

\tmux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
\t\twsMu.Lock()
\t\tconnected := wsActive
\t\twsMu.Unlock()
\t\tw.Header().Set("Content-Type", "application/json")
\t\t_ = json.NewEncoder(w).Encode(map[string]any{
\t\t\t"ok":                true,
\t\t\t"agent":             "${agentName}",
\t\t\t"executorConnected": connected,
\t\t})
\t})

\tmux.HandleFunc("/ws", func(w http.ResponseWriter, r *http.Request) {
\t\tconn, err := runtime.AcceptWebSocket(w, r)
\t\tif err != nil {
\t\t\tlog.Printf("[server] WebSocket accept error: %v", err)
\t\t\treturn
\t\t}
\t\trtClient.SetWebSocket(conn)
\t\twsMu.Lock()
\t\twsActive = true
\t\twsMu.Unlock()
\t\tlog.Println("[server] Executor connected over WebSocket tunnel")
\t})

\tmux.HandleFunc("/api/chat", func(w http.ResponseWriter, r *http.Request) {
\t\tif r.Method != http.MethodPost {
\t\t\thttp.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
\t\t\treturn
\t\t}
\t\tvar req struct {
\t\t\tInput     string \`json:"input"\`
\t\t\tSessionID string \`json:"sessionId"\`
\t\t}
\t\tif err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Input) == "" {
\t\t\thttp.Error(w, "input is required", http.StatusBadRequest)
\t\t\treturn
\t\t}

\t\tflusher, _ := w.(http.Flusher)
\t\tw.Header().Set("Content-Type", "text/event-stream")
\t\tw.Header().Set("Cache-Control", "no-cache")
\t\tw.Header().Set("Connection", "keep-alive")

\t\twriteSSE := func(payload any) {
\t\t\tb, _ := json.Marshal(payload)
\t\t\t_, _ = fmt.Fprintf(w, "data: %s\\n\\n", b)
\t\t\tif flusher != nil {
\t\t\t\tflusher.Flush()
\t\t\t}
\t\t}

\t\tvar sess *runtime.Session
\t\tvar err error
\t\tif req.SessionID != "" {
\t\t\tsess, err = rtClient.LoadChat(r.Context(), req.SessionID)
\t\t} else if customAgentID != "" {
\t\t\tsess, err = rtClient.InitChat(r.Context(), runtime.InitChatOptions{CustomAgentID: customAgentID})
\t\t} else {
\t\t\tsess, err = rtClient.InitChat(r.Context(), runtime.InitChatOptions{Agent: "coding"})
\t\t}
\t\tif err != nil {
\t\t\twriteSSE(map[string]any{"type": "error", "error": err.Error()})
\t\t\treturn
\t\t}
\t\twriteSSE(map[string]any{"type": "session", "sessionId": sess.ID})

\t\tnextInput := req.Input
\t\tfor turn := 0; turn < 5; turn++ {
\t\t\tvar fullReply strings.Builder
\t\t\topts := runtime.StreamOptions{
\t\t\t\tProvider: provider,
\t\t\t\tModel:    model,
\t\t\t\tInput:    nextInput,
\t\t\t\tOnChunk: func(token string) error {
\t\t\t\t\tfullReply.WriteString(token)
\t\t\t\t\twriteSSE(map[string]any{"type": "token", "token": token})
\t\t\t\t\treturn nil
\t\t\t\t},
\t\t\t}
\t\t\tif customAgentID != "" {
\t\t\t\topts.CustomAgentID = customAgentID
\t\t\t} else {
\t\t\t\topts.Agent = "coding"
\t\t\t}
\t\t\tresp, err := sess.Stream(r.Context(), opts)
\t\t\tif err != nil {
\t\t\t\twriteSSE(map[string]any{"type": "error", "error": err.Error()})
\t\t\t\treturn
\t\t\t}
\t\t\treplyText := fullReply.String()
\t\t\tif replyText == "" && resp != nil {
\t\t\t\treplyText = resp.Response
\t\t\t}

\t\t\twsMu.Lock()
\t\t\thasWS := wsActive
\t\t\twsMu.Unlock()
\t\t\tif !hasWS || !strings.Contains(replyText, "<tool") {
\t\t\t\tbreak
\t\t\t}

\t\t\tresults, err := rtClient.ExecuteKmlOverWs(r.Context(), replyText)
\t\t\tif err != nil {
\t\t\t\twriteSSE(map[string]any{"type": "error", "error": err.Error()})
\t\t\t\treturn
\t\t\t}
\t\t\twriteSSE(map[string]any{"type": "tools", "results": results})
\t\t\tif len(results) == 0 {
\t\t\t\tbreak
\t\t\t}

\t\t\tvar sb strings.Builder
\t\t\tsb.WriteString("Local tool execution results:\\n")
\t\t\tfor _, res := range results {
\t\t\t\tsb.WriteString(fmt.Sprintf("<tool_result name=%q success=%t>\\n%s\\n%s</tool_result>\\n", res.Tool, res.Success, res.Output, res.Error))
\t\t\t}
\t\t\tnextInput = sb.String()
\t\t}

\t\twriteSSE(map[string]any{"type": "done", "sessionId": sess.ID})
\t})

\t_ = bufio.NewScanner(strings.NewReader(""))
\tlog.Printf("[server] ${agentName} runtime listening on http://localhost:%s", port)
\tlog.Fatal(http.ListenAndServe(":"+port, mux))
}
`;
}

function buildGoClientMain(agentName: string): string {
  return `package main

import (
\t"bufio"
\t"bytes"
\t"context"
\t"encoding/json"
\t"fmt"
\t"log"
\t"net/http"
\t"os"
\t"strings"

\t"github.com/joho/godotenv"
\t"github.com/kyronixai/executor-go"
)

func main() {
\t_ = godotenv.Load("../.env")

\tserverURL := strings.TrimRight(os.Getenv("SERVER_URL"), "/")
\tif serverURL == "" {
\t\tserverURL = "http://localhost:3001"
\t}
\twsURL := strings.Replace(serverURL, "http", "ws", 1) + "/ws"
\tworkspaceDir := os.Getenv("WORKSPACE_DIR")
\tif workspaceDir == "" {
\t\tworkspaceDir = ".."
\t}

\tctx, cancel := context.WithCancel(context.Background())
\tdefer cancel()

\texecInst, err := executor.NewKyronixExecutorWithOptions(ctx, executor.Options{
\t\tBasePath: workspaceDir,
\t\tWSURL:    wsURL,
\t})
\tif err != nil {
\t\tlog.Fatalf("[client] failed to connect executor to %s: %v", wsURL, err)
\t}
\tdefer execInst.Close()

\tfmt.Printf("[client] ${agentName} executor connected to %s\\n", wsURL)
\tfmt.Printf("[client] Basic Web UI also available at %s\\n\\n", serverURL)

\tscanner := bufio.NewScanner(os.Stdin)
\tsessionID := ""

\tfor {
\t\tfmt.Print("you > ")
\t\tif !scanner.Scan() {
\t\t\tbreak
\t\t}
\t\tprompt := strings.TrimSpace(scanner.Text())
\t\tif prompt == "" {
\t\t\tcontinue
\t\t}
\t\tif prompt == "/exit" || prompt == "/quit" {
\t\t\tbreak
\t\t}

\t\tbody, _ := json.Marshal(map[string]string{
\t\t\t"input":     prompt,
\t\t\t"sessionId": sessionID,
\t\t})
\t\tresp, err := http.Post(serverURL+"/api/chat", "application/json", bytes.NewReader(body))
\t\tif err != nil {
\t\t\tfmt.Printf("[error] %v\\n", err)
\t\t\tcontinue
\t\t}

\t\tfmt.Print("agent > ")
\t\tsse := bufio.NewScanner(resp.Body)
\t\tsse.Buffer(make([]byte, 0, 64*1024), 2*1024*1024)
\t\tfor sse.Scan() {
\t\t\tline := strings.TrimSpace(sse.Text())
\t\t\tif !strings.HasPrefix(line, "data:") {
\t\t\t\tcontinue
\t\t\t}
\t\t\traw := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
\t\t\tvar evt struct {
\t\t\t\tType      string \`json:"type"\`
\t\t\t\tSessionID string \`json:"sessionId"\`
\t\t\t\tToken     string \`json:"token"\`
\t\t\t\tError     string \`json:"error"\`
\t\t\t\tResults   []struct {
\t\t\t\t\tTool    string \`json:"tool"\`
\t\t\t\t\tSuccess bool   \`json:"success"\`
\t\t\t\t\tError   string \`json:"error"\`
\t\t\t\t} \`json:"results"\`
\t\t\t}
\t\t\tif json.Unmarshal([]byte(raw), &evt) != nil {
\t\t\t\tcontinue
\t\t\t}
\t\t\tif evt.SessionID != "" {
\t\t\t\tsessionID = evt.SessionID
\t\t\t}
\t\t\tswitch evt.Type {
\t\t\tcase "token":
\t\t\t\tfmt.Print(evt.Token)
\t\t\tcase "tools":
\t\t\t\tfor _, r := range evt.Results {
\t\t\t\t\tif r.Success {
\t\t\t\t\t\tfmt.Printf("\\n  [tool %s] ok\\n", r.Tool)
\t\t\t\t\t} else {
\t\t\t\t\t\tfmt.Printf("\\n  [tool %s] err: %s\\n", r.Tool, r.Error)
\t\t\t\t\t}
\t\t\t\t}
\t\t\tcase "error":
\t\t\t\tfmt.Printf("\\n[error] %s\\n", evt.Error)
\t\t\t}
\t\t}
\t\t_ = resp.Body.Close()
\t\tfmt.Print("\\n\\n")
\t}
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
    { rel: "README.md", content: buildRootReadme(agentName, stack) },
    { rel: path.join("server", "public", "index.html"), content: buildWebUiHtml(agentName) },
  ];

  if (stack === "ts") {
    files.push(
      { rel: path.join("server", "package.json"), content: buildTsServerPackageJson(agentName) },
      { rel: path.join("server", "tsconfig.json"), content: buildTsConfig() },
      { rel: path.join("server", "src", "index.ts"), content: buildTsServerIndex(agentName) },
      { rel: path.join("client", "package.json"), content: buildTsClientPackageJson(agentName) },
      { rel: path.join("client", "tsconfig.json"), content: buildTsConfig() },
      { rel: path.join("client", "src", "index.ts"), content: buildTsClientIndex(agentName) },
    );
  } else {
    files.push(
      { rel: path.join("server", "go.mod"), content: buildGoServerMod(agentName) },
      { rel: path.join("server", "main.go"), content: buildGoServerMain(agentName) },
      { rel: path.join("client", "go.mod"), content: buildGoClientMod(agentName) },
      { rel: path.join("client", "main.go"), content: buildGoClientMain(agentName) },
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
  console.log("  1. Set KYRONIX_API_KEY in .env (and run `kyronix deploy` to register your agent)");
  if (stack === "ts") {
    console.log("  2. Start server: cd server && npm install && npm run build && npm start");
    console.log("  3. Start client: cd client && npm install && npm run build && npm start");
  } else {
    console.log("  2. Start server: cd server && go mod tidy && go run .");
    console.log("  3. Start client: cd client && go mod tidy && go run .");
  }
  console.log("  4. Chat in the client terminal or open http://localhost:3001");

  return { targetDir, stack, files: created };
}
