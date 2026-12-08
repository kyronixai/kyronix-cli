# Kyronix CLI

Create projects, define custom agents in a file, and deploy them to [Kyronix](https://www.kyronix.tech) from your terminal.

Kyronix runs the agent loop, context, memory, and chat history for you. With the CLI, an agent is a file in your repo (`agent.yml`), and `kyronix deploy` publishes it.

## Install

```bash
npm install -g @kyronixai/cli
```

## Quick start

```bash
kyronix login
kyronix init
cd my-agent
kyronix deploy
```

1. **`kyronix login`** signs you in to your Kyronix account.
2. **`kyronix init`** asks which stack you use (TypeScript or Go; Python is planned), then creates a project with the Kyronix SDKs set up and an example `agent.yml`.
3. **`kyronix deploy`** reads `agent.yml` and creates or updates that custom agent on Kyronix. It prints the agent ID.

## agent.yml

`agent.yml` describes a custom agent: its name, what it does, and the tools it can call.

```yaml
name: shop-assistant
description: Helps shoppers find products, manage their cart, and check orders.

tools:
  - name: search_products
    description: Search the catalog by keyword.
    parameters:
      query:
        type: string
        description: Words to search for.
        required: true

  - name: add_to_cart
    description: Add a product to the current shopper's cart.
    parameters:
      sku:
        type: string
        required: true
      qty:
        type: number
        required: true
```

| Field | Meaning |
| :--- | :--- |
| `name` | Agent name, as it appears in the dashboard. |
| `description` | What the agent is for. |
| `tools[].name` | Tool name. Your code must register a function with exactly this name. |
| `tools[].description` | What the tool does. The model reads this to decide when to call it. |
| `tools[].parameters` | Inputs the tool takes, each with a type, a description, and whether it is required. |

## Run the agent

After `kyronix deploy` prints the agent ID, two SDKs do the rest.

**On your backend,** the Runtime SDK runs the agent by ID. Kyronix handles the agent loop, memory, and chat history.

**Where the tools should run,** the Executor SDK registers one function per tool. The name must match `agent.yml`:

```ts
executor.register("add_to_cart", async ({ sku, qty }) => {
  return cart.add(sku, qty);
});
```

If a tool is listed in `agent.yml` but not registered, the agent run fails with a "tool not found" error. Your tool code runs in your own environment (your server, a worker, or your user's machine). It does not run on Kyronix servers.

## Commands

| Command | What it does |
| :--- | :--- |
| `kyronix login` | Sign in to your Kyronix account (supports automatic browser callback or `--token`). |
| `kyronix init [dir]` | Create a new project with Kyronix set up. Asks for your stack (`ts` or `go`). |
| `kyronix deploy` | Select an organization & project and create or update the custom agent in `agent.yml` (pass `-y` for non-interactive). |
| `kyronix logs [projectId]` | Fetch session logs for a project (`--session <id>` for turn/tool details, `--json` for raw output). |
| `kyronix project create <name>` | Create a project on the Kyronix platform. |
| `kyronix --help` | List all commands and options. |

## Development

```bash
pnpm install
pnpm build
pnpm test
npm link
```

## Keep agent.yml and the dashboard in sync

Treat `agent.yml` as the source of truth. Edit the file and run `kyronix deploy` after every change. Changes made in the dashboard are not written back to the file, so a later deploy can replace them.

## Security

- Keep your Kyronix API key in an environment variable or a `.env` file. Do not commit it.
- `kyronix init` adds `.env` to `.gitignore`.
- Your model provider keys (OpenAI, Anthropic, Gemini, Groq) stay in your Kyronix account. Kyronix adds no markup to token costs.

## Learn more

- Website: https://www.kyronix.tech
- Dashboard: https://www.kyronix.tech/dashboard

## License

