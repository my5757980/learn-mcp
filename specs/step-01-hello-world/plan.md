# Implementation Plan: Step 01 Hello World, a Minimal Remote MCP Server

**Branch**: `main` (feature selected with `SPECIFY_FEATURE=step-01-hello-world`) | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `specs/step-01-hello-world/spec.md`

## Summary

Build Stockroom's proof-of-reach server: a stateless remote MCP server with two read-only tools,
`greet` and `get_time`, served at `/mcp` from a Cloudflare Worker named `learn-mcp-step-01`. The
server uses Cloudflare's `createMcpHandler` (from `agents/mcp/server`), created once at module
level, with a factory that builds a fresh MCP SDK v2 `McpServer` for every request. Zod 4 schemas
define every tool's input and output. A Vitest test running in the Workers runtime proves that 20
concurrent calls never share state. The server is checked with the MCP Inspector, deployed with
Wrangler once the learner approves, and verified in Claude and ChatGPT through Playwright.

## Technical Context

**Language/Version**: TypeScript 7.0.2, strict mode, used only for type-checking (`noEmit`); Wrangler bundles the code with esbuild
**Primary Dependencies**:
- `agents` 0.34.1 (`createMcpHandler`)
- `@modelcontextprotocol/server` 2.4.0 (the MCP SDK v2 version that `agents` lists as its peer), with `@modelcontextprotocol/core` 2.4.0 as its peer
- `zod` 4.6.7

**Dev Dependencies**:
- `wrangler` 4.170.0
- `typescript` 7.0.2
- `@types/node` 26.6.11
- `vitest` 5.1.2
- `@cloudflare/vitest-plugin` 1.10.2
- `@modelcontextprotocol/client` 2.4.0, for tests only

**Storage**: None (no state; nothing kept between requests)
**Testing**:
- Vitest with `@cloudflare/vitest-plugin`, running in the Workers runtime through `exports.default.fetch`
- the MCP Inspector 2.17.0 against the local `/mcp`
- manual checks in Claude and ChatGPT, driven by Playwright

**Target Platform**: Cloudflare Workers (`*.workers.dev`); clients are claude.ai and Claude Desktop (primary) and ChatGPT
**Project Type**: Single Worker project, with the step folder as its root
**Performance Goals**: Both tools are listed within 5 s of adding the server (SC-005); one tool call is a single fast request
**Constraints**:
- Stateless, with no module-scope request data
- MCP spec 2026-07-28, also serving 2025-era stateless clients
- `compatibility_date` set to the UTC creation day, with no `nodejs_compat`
- Cloudflare free plan
- no sign-in

**Scale/Scope**: Demo level: two tools, a handful of calls a day, one Worker

No NEEDS CLARIFICATION remains: [research.md](./research.md) resolves every unknown.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Constitution v1.0.0 gates. All MUST pass; mark each ✅ or ❌ with a one-line reason:

- [x] G1 ✅ Scope is exactly the step README's two tools, deploy and client checks. Only new files are added under `step-01-hello-world/`, and its `README.md` is untouched (I, II).
- [x] G2 ✅ Not applicable yet: there is no sign-in or data until step 4. Nothing here takes a company or user ID (III).
- [x] G3 ✅ There are no secrets in this step. `.dev.vars.example` is committed with a "none needed yet" note, and `wrangler login` keeps its token outside the repo (IV).
- [x] G4 ✅ Every check is mapped:
  - FR-009 → the 20-concurrent Vitest test
  - FR-002 to FR-004 → validation tests
  - FR-010 → the Inspector check
  - FR-011, SC-001 to SC-003 → Playwright checks in Claude and ChatGPT

  The cross-tenant suite starts in step 7 (V).
- [x] G5 ✅ The stack complies: `createMcpHandler` from `agents/mcp/server`, `@modelcontextprotocol/server` v2, every schema wrapped in `z.object`, and no removed or deprecated spec features (VI).
- [x] G6 ✅ The step is isolated in its own folder, with its own `package.json`, lockfile, `tsconfig.json`, `wrangler.jsonc` and Worker `learn-mcp-step-01`, and it imports nothing from other steps (VII).
- [x] G7 ✅ Claude makes no commits or pushes. `wrangler deploy` runs only after the learner says yes, and the learner does the sign-ins (I).

**Skipped on purpose**: `.specify/scripts/powershell/update-agent-context.ps1`. It rewrites the
bootcamp-owned `CLAUDE.md` (Principle II).

**Post-design re-check (after Phase 1)**: ✅ All seven gates still pass. The design adds:
- no stored state and no secret
- no tool beyond `greet` and `get_time`
- no import from another step

Every schema in the contract is a `z.object`. Two claims were checked against `AGENTS.md`:
Node.js compatibility is on by default from 2026-08-04, and ChatGPT's menu is called ChatGPT
Plugins.

## Project Structure

### Documentation (this feature)

```text
specs/step-01-hello-world/
├── spec.md              # /sp.specify output
├── plan.md              # This file (/sp.plan command output)
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output (tool inputs and outputs; no stored data)
├── quickstart.md        # Phase 1 output (run, inspect, test, deploy, connect)
├── contracts/
│   └── mcp-tools.md     # Phase 1 output (tool contracts: schemas, annotations, errors)
├── checklists/
│   └── requirements.md  # spec quality checklist
└── tasks.md             # Phase 2 output (/sp.tasks command - NOT created by /sp.plan)
```

### Source Code (step folder is the project root)

```text
step-01-hello-world/
├── README.md                  # bootcamp-owned, never edited
├── NOTES.md                   # live /mcp URL first; run, test, deploy; learner's reflection last
├── package.json               # scripts: dev, test, deploy, typecheck (wrangler types && tsc)
├── package-lock.json
├── tsconfig.json              # strict, noEmit, moduleResolution bundler, isolatedModules
├── wrangler.jsonc             # name learn-mcp-step-01, main src/index.ts, compatibility_date (UTC day)
├── worker-configuration.d.ts  # generated by `wrangler types`
├── vitest.config.ts           # cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })
├── .dev.vars.example          # placeholder only: no variables needed in step 01
├── src/
│   ├── index.ts               # Worker entry: createMcpHandler(createServer) once, at module level
│   ├── server.ts              # createServer(): a new McpServer per request, registers the tools
│   └── tools/
│       ├── greet.ts           # Zod input/output schemas + handler
│       └── get-time.ts        # Zod input/output schemas + Intl-based handler
├── test/
│   ├── helpers/mcp-client.ts  # SDK v2 client wired to exports.default.fetch
│   ├── smoke.test.ts          # /mcp answers; other paths return 404
│   ├── greet.test.ts          # greet success and validation cases (FR-002, FR-004 to FR-006)
│   ├── stateless.test.ts      # 20 concurrent greet calls, each gets its own name back (FR-009)
│   ├── get-time.test.ts       # get_time zones, UTC default and errors (FR-003, FR-004)
│   └── contract.test.ts       # exactly two tools; schemas and annotations match the contract
├── claude.png                 # evidence: model calling greet in Claude
└── chatgpt.png                # evidence: model calling greet in ChatGPT
```

**Structure Decision**: A single Worker project rooted at `step-01-hello-world/`. Each tool keeps
its schema and handler in its own file under `src/tools/`, so later steps can add tools without
touching the entry point, and a learner can read each tool on its own.

## Design Notes

- **Two lifetimes.** `src/index.ts` creates the handler once, because it holds no request data.
  `createServer()` builds a new `McpServer` and registers both tools on every request. Nothing about
  a request is kept in module scope.
- **Both protocol eras.** `createMcpHandler` keeps its default `legacy: "stateless"`, so it serves
  2026-07-28 requests and stateless 2025-era requests from the same `/mcp` endpoint. Claude and
  ChatGPT keep working while they adopt the new revision (research R1).
- **Errors are results, not crashes.**
  - Schema failures (a missing, empty or too-long name) come back from the SDK as `isError: true`
    results carrying the schema's own messages.
  - An unknown time zone is caught (as a `RangeError` from `Intl`) and returned as an `isError: true`
    result that names the bad value and suggests `Asia/Karachi` (research R4).
- **Structured plus text.** Every successful result returns a one-line text summary and a
  `structuredContent` object validated by the tool's `outputSchema`.
- **Annotations.** Both tools declare `readOnlyHint: true`, `destructiveHint: false` and
  `openWorldHint: false`, and each has a short `title` (also set in the annotations). The
  build-mcp-server skill lists `readOnlyHint`, `destructiveHint` and `title` as Anthropic
  Directory requirements.

## Complexity Tracking

No constitution violations, so nothing needs justifying.
