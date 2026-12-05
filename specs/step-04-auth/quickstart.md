# Quickstart: Step 04 Auth

Commands run from `step-04-auth/` unless stated otherwise. A step marked **(approval)** changes the
learner's Cloudflare account or publishes something, so it waits for the learner's yes.

## 1. Set up the step (README prompt 1, AGENTS.md "Copying a step")

1. Copy step 03's source and config into `step-04-auth/`: `src/`, `test/`, `package.json`,
   `package-lock.json`, `tsconfig.json`, `vitest.config.ts` and `wrangler.jsonc`. Skip `README.md`,
   `NOTES.md`, the screenshots, `node_modules/`, `.wrangler/`, `dist/` and `.dev.vars`.
2. Rename `learn-mcp-step-03` to `learn-mcp-step-04` everywhere (the Worker name, `package.json`
   and the server name), and set `compatibility_date` to `2026-12-04`.
3. **(approval)** Create the step's own storage:

   ```text
   npx wrangler kv namespace create learn-mcp-step-04-notes
   npx wrangler d1 create learn-mcp-step-04-auth
   ```

   Put both IDs in `wrangler.jsonc` (binding `NOTES` for KV, `DB` for D1, with
   `migrations_dir: "migrations"`). IDs are identifiers, not secrets. If the account already has 10
   D1 databases, stop and follow `docs/costs-and-cleanup.md`.
4. `npm install better-auth@1.7.29 @better-auth/mcp@1.7.29 @better-auth/cimd@1.7.29` and
   `npm install -D auth@1.7.29`, with exact pins.
5. Copy `.dev.vars.example` to `.dev.vars`, and fill in a new secret of at least 32 characters, for
   example from `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
   Set `BETTER_AUTH_URL=http://localhost:8787`. `.dev.vars` is git-ignored and never shared.

## 2. The schema

```text
npx auth generate --config auth-schema.config.ts --adapter kysely --dialect sqlite --output migrations/0001_better_auth.sql
npx wrangler d1 migrations apply learn-mcp-step-04-auth --local
```

Read the generated SQL before applying it. The tests apply the same file to their own D1.

## 3. Run and test

```text
npm run typecheck
npm test
npm run dev        # http://localhost:8787
```

Quick checks against the local server:

```text
curl -i -X POST http://localhost:8787/mcp -H "content-type: application/json" -d "{}"
#   -> 401, and WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp", scope="notes"
curl -s http://localhost:8787/.well-known/oauth-protected-resource/mcp
curl -s http://localhost:8787/.well-known/oauth-authorization-server/api/auth
```

## 4. MCP Inspector, locally

```text
npx @modelcontextprotocol/inspector
```

Connect to `http://localhost:8787/mcp` with Streamable HTTP and start the OAuth flow from the
Inspector. Sign in, or create a test account such as `rep.a@stockroom.test`, allow access, then
call `create_note` and `list_notes`. Never type the Inspector's session token into files or chat.

ChatGPT is not tested locally: its client document can come back as a bot-check page (README tip).

## 5. Deploy (README prompt 7)

1. **(approval)** Apply the migration to the remote database:

   ```text
   npx wrangler d1 migrations apply learn-mcp-step-04-auth --remote
   ```

2. **(approval)** Set the production secret, a new value that is not the local one:

   ```text
   npx wrangler secret put BETTER_AUTH_SECRET
   ```

3. **(approval)** `npm run deploy`. Check the live endpoint:

   ```text
   curl -i -X POST https://learn-mcp-step-04.yaseen-fde.workers.dev/mcp -H "content-type: application/json" -d "{}"   # 401
   ```

4. Check that steps 01, 02 and 03 still answer at their URLs (SC-009).
5. Run `npx wrangler tail learn-mcp-step-04 --format json` during the client checks. It records the
   registration way, the scopes, the CPU time of sign-in, and the tool calls.

## 6. Connect and sign in from each client

**claude.ai**:
1. Go to **+**, then **Plugins**, then **Add**, then **Add custom connector**. Paste
   `https://learn-mcp-step-04.yaseen-fde.workers.dev/mcp` and name it `Stockroom step 04`.
2. Connect. The sign-in page opens. Create or sign in with a test account, and allow access on the
   consent page.
3. Ask Claude to save a note for Karachi Foods, then to list your notes. Take `claude.png` (crop out
   anything private).

**Claude Desktop**: the same account's connectors appear. Check that the step 04 connector is on
and works, and record the result.

**ChatGPT**:
1. Open **Plugins**, add a custom MCP server with the same URL, and choose OAuth.
2. Sign in with the same test account and allow access.
3. List the notes. The Claude note appears. Save one, and see it in Claude. Take `chatgpt.png`.

**Isolation, live**: sign in as a second test account, for example `rep.b@stockroom.test`, in the
Inspector or another client, and list the notes. None of account A's notes appear.

After the checks, restore the connector toggles as they were, so earlier steps' connectors keep
the state their graders expect.

## 7. Before the tag

- Write the security review's findings in NOTES.md (README prompt 8).
- Write the NOTES.md sections from FR-024, the URL first.
- The learner records the defence (up to five minutes, in their own voice), uploads it as an
  unlisted video, and adds the link. Claude explains the code beforehand, but writes no script.
- The learner chooses the Reflection lines, and Claude polishes them.
- Then the commit, the tag `step-04-done` and the push, in GitHub Desktop or by Claude only if the
  learner asks again for this step.
