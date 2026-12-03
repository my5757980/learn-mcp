# Research: Step 01 Hello World

Sources checked on 2026-12-03:
- `npm view` for versions, peer dependencies and engines
- Cloudflare Agents docs and the MCP TypeScript SDK docs, through Context7
- Cloudflare's Vitest integration docs

## R1. Serving `/mcp` statelessly

- **Decision**: Use `createMcpHandler(createServer)` from `agents/mcp/server`, created once at
  module scope. The `createServer` factory returns a new `McpServer` from
  `@modelcontextprotocol/server` and registers the tools. Keep the default `legacy: "stateless"`.
- **Rationale**:
  - The step and constitution Principle VI require Cloudflare's stateless handler with SDK v2.
  - Cloudflare's docs say the factory is called per request, so concurrent requests never share
    a server.
  - The default mode serves 2026-07-28 requests and stateless 2025-era requests from the same
    endpoint, which keeps Claude and ChatGPT working while they adopt the new revision.
- **Alternatives considered**:
  - The `McpAgent` class: deprecated, and forbidden by the step.
  - The `createMcpHandler` that `@modelcontextprotocol/server` exports itself: it works, but the
    step names Cloudflare's.
  - `legacy: "reject"`: it would refuse clients still on the 2025 wire format.

## R2. Versions to pin (from npm, 2026-12-03)

| Package | Version | Note |
| --- | --- | --- |
| `agents` | 0.34.1 | Exports `./mcp/server`. Lists `@modelcontextprotocol/server` 2.4.0 as an optional peer |
| `@modelcontextprotocol/server` | 2.4.0 | MCP SDK v2 (never `@modelcontextprotocol/sdk`, which is v1). Peers: `zod ^4.2.0`, `@modelcontextprotocol/core` 2.4.0 |
| `@modelcontextprotocol/core` | 2.4.0 | Peer of the server package. Pinned explicitly so the lockfile is deterministic |
| `zod` | 4.6.7 | Zod 4 |
| `wrangler` | 4.170.0 | dev |
| `typescript` | 7.0.2 | `latest` dist-tag. Type-check only |
| `@types/node` | 26.6.11 | dev; listed in tsconfig `types` as the step asks |
| `vitest` | 5.1.2 | dev |
| `@cloudflare/vitest-plugin` | 1.10.2 | dev; peer `vitest ^4.1.0 || ^5.0.0` |
| `@modelcontextprotocol/client` | 2.4.0 | dev; tests only |
| `@modelcontextprotocol/inspector` | 2.17.0 | run with `npx`; engines `^24.22.1 || >=26.12.1`, and local Node is 26.13.0 ✅ |

**Risk**: `agents` lists many peers (`ai`, `react`, `vite` …). Only `zod` and the MCP server
packages are needed. If `npm install` pulls in or complains about others, record it and pin what
it needs.

## R3. Registering tools (SDK v2)

- **Decision**: Register each tool with `server.registerTool(name, config, handler)`:
  - `config` holds `title`, `description`, `inputSchema: z.object(...)`,
    `outputSchema: z.object(...)` and `annotations: { readOnlyHint: true, openWorldHint: false }`.
  - The handler returns `{ content: [{ type: "text", text }], structuredContent }`.
- **Rationale**:
  - The SDK docs say one Zod object schema gives the advertised JSON Schema, argument validation
    and the handler's types.
  - With `outputSchema`, `structuredContent` is validated before it leaves the server.
  - Arguments that fail the schema return `isError: true`, and the handler never runs.
- **Alternatives considered**: A bare shape (`{ name: z.string() }`), shown in some Cloudflare
  examples, is deprecated in SDK v2 and forbidden by `AGENTS.md`.

## R4. Error design

- **Decision**: Name rules live in the schema, each with its own message:
  - at least 1 character, at most 100
  - not only whitespace
  - messages such as "A name is required, for example "Ayesha"."

  For time zones, `Intl.DateTimeFormat` throws a `RangeError` on an unknown zone. The handler
  catches it and returns `isError: true` with the text: Unknown time zone "<value>". Use an IANA
  name such as "Asia/Karachi" or "UTC".
- **Rationale**: These are clear, recoverable errors with an example (FR-004, SC-006). No crash
  and no generic failure.
- **Verify during implementation**: that SDK 2.4.0 skips `outputSchema` validation for
  `isError: true` results, with a test. If it doesn't, return the error without `structuredContent`
  in the form the SDK accepts. Also confirm that Zod 4 custom messages use the `error` key.

## R5. Computing the time

- **Decision**: Compute the time with `Intl.DateTimeFormat` for the zone (default `UTC`):
  - **ISO 8601 with offset**: built from `formatToParts` with `hourCycle: "h23"`, plus
    `timeZoneName: "longOffset"`, so "GMT+05:00" becomes `+05:00` and plain "GMT" becomes `Z`.
  - **Readable**: `dateStyle: "full", timeStyle: "long"`.
  - The result also names the zone it used.
- **Rationale**: No date library is needed, and the Workers runtime ships full Intl data.
- **Note**: Inside a Worker, `Date.now()` only advances after I/O (a Spectre mitigation). That is
  still accurate to the request, which comfortably meets the one-minute check in SC-003.
- **Alternatives considered**: Temporal or a date library. Both add a dependency or uncertain
  runtime support for no gain here.

## R6. Testing in the Workers runtime

- **Decision**: Configure `vitest.config.ts` with
  `cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })` from
  `@cloudflare/vitest-plugin` and `defineConfig` from `vitest/config`. Tests call the Worker
  through `exports.default.fetch` from `cloudflare:workers`, which replaces the deprecated `SELF`.
  They drive it with the SDK v2 client (`@modelcontextprotocol/client`), through a transport whose
  fetch is routed to `exports.default.fetch`.
- **Rationale**: A real client produces exactly the headers and envelope that 2026-07-28 requires:
  the SEP-2243 headers `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name`, plus the per-request
  `_meta` envelope. A hand-rolled modern request that misses one is refused.
- **Fallback, if the transport cannot take a custom fetch**: send raw JSON-RPC `tools/call`
  requests that carry those three headers and the `_meta` envelope, checked against the SDK docs.
- **Stateless test (FR-009)**: Send 20 `greet` calls at once with names `user-1` to `user-20`.
  Each response must contain its own name and no other.

## R7. Local inspection

- **Decision**: Run `npm run dev` (Wrangler at `http://localhost:8787`), then
  `npx @modelcontextprotocol/inspector@2.17.0` against `http://localhost:8787/mcp` (Streamable
  HTTP). List the tools, then call each one. Prefer the Inspector's CLI mode for a scripted check,
  and use its web UI through Playwright when the learner wants to watch.
- **Rationale**: The step requires an Inspector pass before deploying (FR-010).

## R8. Deploying and connecting

- **Decision**:
  - The learner signs in with `wrangler login` (browser OAuth; no token in the repo).
  - Claude runs `npm run deploy` only after the learner approves.
  - The URL is `https://learn-mcp-step-01.<subdomain>.workers.dev/mcp`.
  - Claude: add the URL under Customize → Connectors (one custom connector on the Free plan, so
    remove older ones first).
  - ChatGPT: add it as a custom MCP server in ChatGPT Plugins.
  - Playwright drives both sites and saves `claude.png` and `chatgpt.png`. The learner signs in
    and Claude never handles passwords.
- **Risk**: A new Cloudflare account may first need a `workers.dev` subdomain, and Wrangler may
  prompt for it interactively. If so, the learner registers it once in the dashboard.

## R9. TypeScript and Wrangler config

- **Decision**:
  - **tsconfig**: `strict`, `noEmit`, `module: "ESNext"`, `target`/`lib` ES2024,
    `moduleResolution: "bundler"`, `isolatedModules`,
    `types: ["./worker-configuration.d.ts", "node"]`.
  - **Scripts**: `typecheck: "wrangler types && tsc"`.
  - **Wrangler**: `wrangler.jsonc` with `name: "learn-mcp-step-01"`, `main: "src/index.ts"`, and
    `compatibility_date` set to the UTC date of the day the files are created (2026-12-03 if
    built today). No `nodejs_compat`.
- **Rationale**: These are the step's exact instructions and `AGENTS.md`'s tooling row.
  Node.js compatibility is on by default from 2026-08-04.

## R10. SpecKit agent context

- **Decision**: Do not run `update-agent-context.ps1 -AgentType claude`.
- **Rationale**: It rewrites the repo-root `CLAUDE.md`, which is bootcamp-owned (constitution
  Principle II). The repo's `CLAUDE.md` already imports `AGENTS.md`, which describes the full
  stack.
