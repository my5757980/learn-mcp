# Quickstart: Step 01 Hello World

Run every command from inside `step-01-hello-world/`. No secrets are needed in this step.

## 1. Install and type-check

```bash
npm install
npm run typecheck      # wrangler types && tsc (noEmit)
```

## 2. Run locally and inspect

```bash
npm run dev            # Wrangler serves http://localhost:8787
npx @modelcontextprotocol/inspector@2.17.0
```

In the Inspector, choose Streamable HTTP, connect to `http://localhost:8787/mcp`, list the tools
(you should see `greet` and `get_time`), and call each one:
- `greet` with `{ "name": "Ayesha" }` returns "Hello, Ayesha! Welcome to Stockroom."
- `get_time` with `{ "timezone": "Asia/Karachi" }` returns the current Karachi time
- `get_time` with `{ "timezone": "Mars/Olympus" }` returns a clear error

## 3. Run the tests

```bash
npm test               # Vitest in the Workers runtime
```

Expected: the stateless test (20 concurrent greetings, each with its own name) and the
validation tests all pass.

## 4. Deploy (only when you approve)

```bash
npx wrangler login     # you sign in, in the browser
npm run deploy         # wrangler deploy
```

The MCP URL is `https://learn-mcp-step-01.<your-subdomain>.workers.dev/mcp`. Put it on the first
line of `NOTES.md`.

On an account's first deploy, Wrangler tries to register a workers.dev subdomain. If that name is
taken, the deploy stops. Register another subdomain once for the account, then deploy again. A new
subdomain can take a few minutes before HTTPS works.

## 5. Connect and check in the clients

- **Claude**: under Customize → Connectors (in December 2026 this opens the Plugins page), choose
  **Add** → **Add custom connector**, enter the URL, and choose **No sign in**. On the Free plan,
  remove older connectors first.

  Ask "Use the greet tool from my Stockroom step 01 connector to greet me. My name is Ayesha." and
  check that the model calls `greet`. Name the connector: claude.ai loads connector tools only when
  needed, so a bare "Please greet me" may be answered without the tool. Save the screenshot as
  `claude.png`.
- **ChatGPT**: in ChatGPT Plugins choose **Add** → **Add custom MCP server**, enter the URL, choose
  **No authentication**, then **Create as a plugin** → **Connect**.

  In a chat, type **@**, pick the plugin, and ask "Greet me with the greet tool and show its exact
  reply. My name is Ayesha." Save `chatgpt.png`. ChatGPT sometimes shortens the tool's words, so
  `npx wrangler tail` is the proof that the tool was called: it shows `tools/call` and the tool's
  name for each request.
- Also ask "What time is it in Asia/Karachi?" and check that `get_time` is chosen.

## 6. Finish

Run the end-of-step review from `docs/panaversity-ai-method.md`. Write your three reflection lines
in `NOTES.md`. Then read the diff, commit, tag `step-01-done` and push, all yourself in GitHub
Desktop.
