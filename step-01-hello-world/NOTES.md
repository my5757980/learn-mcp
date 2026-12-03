https://learn-mcp-step-01.yaseen-fde.workers.dev/mcp

# Step 01 notes: Hello World MCP server

A stateless remote MCP server on Cloudflare Workers with two read-only tools: `greet` and
`get_time`.

**Done when:** `greet` and `get_time` work from the live `/mcp` address in both Claude and ChatGPT,
the 20-concurrent-requests test passes, and no secret is committed.

**Answer: yes.**

- Both tools work live in Claude and in ChatGPT; see Checks below, `claude.png` and
  `chatgpt.png`.
- The 20-concurrent-requests test passes in both protocol eras, in `test/stateless.test.ts`.
- A scan of the step folder on 2026-12-03 found no token, key or account ID. `.dev.vars` and
  `.wrangler/` are git-ignored.

## Run locally

```bash
cd step-01-hello-world
npm install
npm run dev      # serves http://localhost:8787/mcp
```

To inspect the local server, list its tools with the Inspector:

```bash
npx @modelcontextprotocol/inspector@2.17.0 --cli http://localhost:8787/mcp --method tools/list
```

To call a tool, add its name and arguments:

```bash
npx @modelcontextprotocol/inspector@2.17.0 --cli http://localhost:8787/mcp --method tools/call --tool-name greet --tool-arg name=Ayesha
```

## Test

```bash
npm run typecheck   # wrangler types && tsc
npm test            # 24 tests, run inside the Workers runtime
```

- **smoke**: `/mcp` serves MCP 2026-07-28 clients and stateless 2025-era clients; other paths
  return 404.
- **greet**: names in any script, the 1 to 100 character limit, and clear errors.
- **stateless**: 20 concurrent `greet` calls each get their own name back, in both protocol eras.
- **get_time**: named zones, the UTC default, half-hour offsets, and unknown zones.
- **contract**: `tools/list` matches the contract: exactly two tools, with their schemas and
  annotations.

## Deploy

```bash
npx wrangler login   # once, in the browser
npm run deploy
```

The account's workers.dev subdomain is `yaseen-fde`. It was registered once, on 2026-12-03, so
every step deploys to `learn-mcp-step-NN.yaseen-fde.workers.dev`.

## Connect it to Claude and ChatGPT

These steps were checked against the official docs on 2026-12-03.

- **Claude**:
  1. Go to Customize → Connectors, choose **+ Add**, then **Add custom connector**. On
     2026-12-03, Customize → Connectors opened the **Plugins** page, where the steps are **Add** →
     **Add custom connector**.
  2. Enter a name and the `/mcp` URL, then **Continue**.
  3. Under Authentication choose **No sign in**, then **Add**.

  The Free plan allows one custom connector. In a chat, turn the connector on with **+** →
  **Connectors**.
- **ChatGPT** (this worked on the Free plan on 2026-12-03):
  1. Go to [ChatGPT Plugins](https://chatgpt.com/plugins), choose **Add**, then **Add custom MCP
     server**.
  2. Enter a name and, under Connection, the Server URL. Set Authentication to **No
     authentication**.
  3. Tick **I understand and want to continue**, choose **Create as a plugin**, then **Connect**.

  In a chat, type **@** and pick the plugin. Our tools are marked read-only (`readOnlyHint`), so
  ChatGPT doesn't ask for confirmation before calling them.

## Why each request gets its own McpServer

One Worker serves many requests at the same time. An `McpServer` can be connected to only one
request's transport at a time: the SDK refuses a second connection until the first is closed. A
single server shared at module level would therefore make concurrent callers fail or wait, and
anything it remembered would be visible to the next caller.

So `src/index.ts` creates the handler once, because it holds no request data, and the handler
calls `createServer()` to build a fresh server for every request. `test/stateless.test.ts` proves
this with 20 concurrent calls.

## Checks

- **Local Inspector (2026-12-03)**: `tools/list --strict` showed `greet` and `get_time` with no
  portability problems.
  - `greet` "Ayesha" returned "Hello, Ayesha! Welcome to Stockroom."
  - `greet` with an empty or missing name returned "A name is required, for example "Ayesha"."
  - `get_time` "Asia/Karachi" returned the right time at `+05:00`.
  - `get_time` with no zone returned UTC.
  - `get_time` "Mars/Olympus" returned a clear error with a valid example.
- **Live server (2026-12-03)**: The same Inspector checks against the live `/mcp` URL passed.
  `tools/list --strict` showed both tools with no problems, and `greet`, `get_time`
  "Asia/Karachi" and `get_time` "Mars/Olympus" all returned the expected results. The root path
  returns 404.
- **Claude (claude.ai on the Pro plan, 2026-12-03)**: Added the connector, and Claude listed
  `get_time, greet` as read-only tools.
  - 3 of 3 fresh chats called `greet` and returned the exact name: Ayesha, یاسین and Bilal.
    `claude.png` shows one of them.
  - 4 of 4 time questions called `get_time` with the right time: Karachi, London, New York, and
    UTC when no zone was given.
  - "Say hi to Sara and tell me the time" called both tools.
  - claude.ai loads connector tools only when needed, so a bare "Please greet me" was answered
    without the tool. Naming the connector ("use the greet tool from my Stockroom step 01
    connector") made Claude load it and call `greet`.
- **ChatGPT (chatgpt.com on the Free plan, 2026-12-03)**: Added the server as a custom MCP plugin
  with no authentication. ChatGPT read the server's version, 1.0.0.
  - 3 of 3 chats that used `@Stockroom step 01` called `greet` and returned the exact name:
    Bilal, Ayesha and یاسین. `chatgpt.png` shows the Ayesha chat.
  - "What time is it in Asia/Karachi right now?" called `get_time` and gave the right time.
  - The Worker's live log (`wrangler tail`) confirms these four calls. All four requests came
    from `openai-mcp/1.0.0` with MCP protocol `2026-07-28`, sent `tools/call` with the tool's name
    (`greet` ×3, then `get_time`), and got a 200 response.
  - ChatGPT sometimes shortens the tool's words: one chat showed "Hello, Bilal! Welcome!", even
    though the log shows `greet` was called. Asking for "its exact reply" made it quote "Hello,
    Ayesha! Welcome to Stockroom." word for word.
  - An earlier Bilal chat, sent before the log was running, can't be confirmed, so it isn't
    counted.

- **Clean install (2026-12-03)**: After `npm ci`, the typecheck passed, 24 of 24 tests passed, and
  the local Inspector checks passed again.
- **Listing speed**: A live `tools/list` returns both tools in 0.15 to 0.33 s. In Claude, both
  tools were listed as soon as the "Connecting…" dialog closed. That wasn't timed with a
  stopwatch.

## End-of-step review (2026-12-03)

The pass-or-fail checks all pass: 24 of 24 tests, the typecheck, and the live checks in Claude and
ChatGPT. The learner still has the submission checklist's sync, commit, tag, reflection and form.

| Area | Grade | Evidence |
| --- | --- | --- |
| Correctness | 9.5 | 24 of 24 tests, including 20 concurrent greetings in both protocol eras. Both tools worked live in both clients, confirmed by the Worker's log. |
| Security and tenant isolation | 9.5 | No secrets or account ID in the repo. Tight Zod limits (name ≤ 100, zone ≤ 64). Both tools are read-only with correct annotations. There's no shared state, because each request gets a fresh `McpServer`. Step 01 has no tenants yet. |
| Clarity | 9.5 | Small files with "why" comments: `src/index.ts:4-12` and `src/tools/get-time.ts:47-48`. One Zod schema per tool, and tests named by behaviour. |

Known limits, all below the bar for a lower grade:

- The server has no sign-in, so anyone with the URL can call it. That's fine for two harmless
  read-only tools, and sign-in arrives in step 4.
- In `src/tools/get-time.ts:54`, the formatter is named `readable`, the same as the output field
  it fills. It was left as is so the repo stays identical to the deployed version.

## Other notes

- `npm audit`: the production dependencies have no known vulnerabilities. Four high-severity
  advisories are in development-only tooling: the `ws` package inside miniflare, Wrangler's local
  simulator. That tooling is never deployed.

## Reflection

- What I learned: How a remote MCP server on Cloudflare Workers connects to Claude and ChatGPT.
  A tool's name and description work like a prompt: clear ones let the model choose the right
  tool, such as `get_time` for time questions and `greet` for greetings.
- What was hard and how I got past it: In ChatGPT, I couldn't tell from the reply alone whether
  my tool had really run, because ChatGPT shortened the tool's words. The Worker's live request log
  (`wrangler tail`) settled it: it showed each `tools/call` and the tool's name.
- What I will learn next on my own: I'll keep building on my past year of hands-on AI
  engineering (real projects, servers, DevOps and deployments) by going deeper into MCP, as I work
  toward the Forward Deployed Engineer role I've applied for.
