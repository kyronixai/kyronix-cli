import { execFile } from "node:child_process";
import http from "node:http";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { KyronixApiError, KyronixClient } from "../api.js";
import { getConfigPath, loadConfig, resolveBaseUrl, saveConfig } from "../config.js";

export interface LoginOptions {
  token?: string;
  baseUrl?: string;
  noBrowser?: boolean;
}

function openBrowser(url: string): void {
  const platform = process.platform;
  if (platform === "win32") {
    execFile("cmd", ["/c", "start", "", url], () => {});
  } else if (platform === "darwin") {
    execFile("open", [url], () => {});
  } else {
    execFile("xdg-open", [url], () => {});
  }
}

async function waitForBrowserOrPaste(baseUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let rl: readline.Interface | undefined;

    const cleanup = () => {
      server.close();
      if (rl) {
        rl.close();
      }
    };

    const finish = (token: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(token);
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      if (reqUrl.pathname !== "/callback") {
        res.writeHead(404);
        res.end("Not found");
        return;
      }

      const token = reqUrl.searchParams.get("token")?.trim();
      const err = reqUrl.searchParams.get("error")?.trim();

      res.setHeader("Content-Type", "text/html; charset=utf-8");
      if (token) {
        res.writeHead(200);
        res.end(
          `<!doctype html><html><body style="font-family:system-ui,sans-serif;background:#0b0d10;color:#f3f4f6;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0"><div style="background:#141820;border:1px solid #262c36;border-radius:12px;padding:24px;max-width:420px;text-align:center"><h2 style="margin:0 0 8px">Kyronix CLI Authenticated</h2><p style="margin:0;color:#9ca3af">You can close this browser tab and return to your terminal.</p></div></body></html>`,
        );
        finish(token);
      } else {
        res.writeHead(400);
        res.end(`Authentication failed: ${err ?? "missing token"}`);
        fail(new Error(`Browser authentication failed: ${err ?? "missing token"}`));
      }
    });

    const startPrompt = () => {
      rl = readline.createInterface({ input, output });
      rl.question("Waiting for browser authentication (or paste token here): ")
        .then((answer) => {
          const trimmed = answer.trim();
          if (trimmed) {
            finish(trimmed);
          } else if (!settled) {
            fail(new Error("Login aborted: no token provided."));
          }
        })
        .catch(() => {
          // Ignore readline close when browser callback completes first.
        });
    };

    server.on("error", () => {
      const loginUrl = `${baseUrl}/auth/github/login?client=cli`;
      console.log(`Sign in to Kyronix in your browser:\n  ${loginUrl}\n`);
      openBrowser(loginUrl);
      startPrompt();
    });

    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        const loginUrl = `${baseUrl}/auth/github/login?client=cli`;
        console.log(`Sign in to Kyronix in your browser:\n  ${loginUrl}\n`);
        openBrowser(loginUrl);
        startPrompt();
        return;
      }
      const callbackUrl = `http://127.0.0.1:${addr.port}/callback`;
      const loginUrl = `${baseUrl}/auth/github/login?client=cli&redirect_uri=${encodeURIComponent(callbackUrl)}`;
      console.log(`Sign in to Kyronix in your browser:\n  ${loginUrl}\n`);
      openBrowser(loginUrl);
      startPrompt();
    });

    setTimeout(() => fail(new Error("Login timed out waiting for authentication.")), 5 * 60 * 1000).unref();
  });
}

export async function runLogin(options: LoginOptions): Promise<void> {
  const config = await loadConfig();
  const baseUrl = resolveBaseUrl(config, options.baseUrl);

  let token = options.token?.trim();
  if (!token) {
    if (options.noBrowser) {
      const loginUrl = `${baseUrl}/auth/github/login?client=cli`;
      console.log(`Sign in to Kyronix in your browser:\n  ${loginUrl}\n`);
      const rl = readline.createInterface({ input, output });
      try {
        token = (await rl.question("Paste your Kyronix session token: ")).trim();
      } finally {
        rl.close();
      }
    } else {
      token = await waitForBrowserOrPaste(baseUrl);
    }
  }

  if (!token) {
    throw new Error("Login aborted: no token provided.");
  }

  const client = new KyronixClient(baseUrl, token);
  let user: { id?: string; email?: string; name?: string } | undefined;
  try {
    const me = await client.getMe();
    user = {
      id: me.id,
      email: me.email,
      name: me.name ?? me.username,
    };
  } catch (err) {
    if (err instanceof KyronixApiError && (err.status === 401 || err.status === 403)) {
      throw new Error(`Authentication failed (${err.status}): invalid or expired token.`);
    }
    throw err;
  }

  await saveConfig({
    ...config,
    baseUrl,
    token,
    user,
  });

  const who = user?.email ?? user?.name ?? "authenticated user";
  console.log(`Logged in as ${who}.`);
  console.log(`Credentials saved to ${getConfigPath()}`);
}
