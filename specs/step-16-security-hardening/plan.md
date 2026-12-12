# Implementation Plan: Step 16, Security Hardening

**Spec**: [spec.md](./spec.md) · **Date**: 2026-12-12

## Summary

Copy step 15, then add four layers in front of and around the tools: an Origin check and a scope gate
in front of `/mcp`, confirmations inside the destructive tools, and a wrapper around every tool that
counts the call, writes the audit row and logs one line. Write SECURITY.md as the threat model, with a
test for each risk.

## Technical context

TypeScript (strict), Cloudflare Workers, `agents` `createMcpHandler`, MCP SDK v2
(`@modelcontextprotocol/server` 2.4.0), Zod 4, Better Auth with `@better-auth/mcp`, Neon through
Hyperdrive, Durable Objects, Queues, Workflows, Vitest with `@cloudflare/vitest-plugin`. Nothing new is
installed.

## Key decisions

1. **Scopes: three, checked in two places.** `sales` (read, every request, as before), `sales:write`
   (anything that changes data) and `company:admin` (managing the company). A gate in front of the MCP
   handler reads the JSON-RPC body of a `tools/call`, asks the SDK's `requireScopes(...)` for the tool's
   scopes whether a challenge is needed, and answers with the SDK's `bearerAuthChallengeResponse` (403,
   `insufficient_scope`, the scopes, `resource_metadata`). The role in D1 is still checked by each tool:
   the scope says what the app may do, the role what the person may do. Alternative rejected: the
   transport's `setScopeChallengeResolver`, because `createMcpHandler` from `agents` builds its own
   transport.
2. **Confirmations in the tool, verified in the tool.** `src/security/confirm.ts` builds a codec for
   each call with `createRequestStateCodec({ key, ttlSeconds: 300, bind })`, where `bind` returns the JSON
   of `["stockroom.confirm.v1", orgId, userId, tool, canonical arguments]` (keys sorted, the
   `confirmation` argument left out). The same sealed string is the MRTR `requestState` (clients with
   form elicitation) and the two-call `confirmation` argument (clients without). The server-level
   `requestState.verify` hook is not used: it can't see the tool's name or arguments, and the tool
   verifies before doing anything. The typed word is compared trimmed and case-insensitively.
3. **One wrapper for every tool.** `createServer` wraps `server.registerTool` once, so each of the 28
   tools gets the call limit, the audit row and the audit log line without a change in each file.
   The call limit uses Cloudflare's rate limiting binding (`CALL_LIMIT`, 120 calls in 60 seconds, keyed
   `org:<orgId>:user:<userId>:calls`), not the person's Durable Object: the binding answers from a local
   counter, while a Durable Object call on every tool call would add a round trip to every read. It is
   approximate per Cloudflare location (a residual risk in SECURITY.md); step 11's exact change limit
   stays in the object. Successful answers of tools that carry stored text get the data-not-instructions
   note as their own block, here too.
4. **Audit in Neon.** Migration 0020 adds `audit_log` (append-only: the connector role gets INSERT and
   SELECT only), with the same forced row-level security as every business table. A failed audit write
   is logged and never changes the tool's answer.
5. **Origin allowlist.** The SDK's `originValidationResponse` with localhost, the Worker's own host,
   claude.ai, claude.com, chatgpt.com and chat.openai.com. Clients that call from servers send no
   Origin, which passes. The agents MCP handler checks Origin too (by default only localhost and a
   workers.dev host), so it gets the same list through `allowedOriginHostnames`.
6. **New account.** Cloudflare account 2 reached its 10 Hyperdrive configurations, so step 16 deploys to
   a new free account (the learner's choice, 2026-12-12); the Neon branch `step-16` is in `learn-mcp-2`.

## Files

- `src/security/scopes.ts`, `src/security/scope-gate.ts`, `src/security/origin.ts`
- `src/security/confirm.ts`, `src/security/canonical.ts`
- `src/security/audit.ts` (the wrapper), `src/security/call-limit.ts`, `db/migrations/0020_audit_log.sql`
- Changes: `src/index.ts`, `src/server.ts`, `src/auth/auth.ts`, `src/auth/mcp-guard.ts`, the eight
  confirmed tools, `src/tenancy/members.ts` (the removal preview), `wrangler.jsonc`, `vitest.config.ts`,
  `.dev.vars.example`
- Tests: `test/security/*.test.ts`, `test/widgets/untrusted-text.test.tsx`, the test helpers
- `SECURITY.md`, `NOTES.md`

## Risks

- Clients that ask only for `sales` get 403 on writes until they connect again; the 401 challenge names
  every scope, so a new connection asks for all three.
- A client without elicitation could send the token back without asking; its own tool approval is the
  guard there (SECURITY.md, residual risks).
