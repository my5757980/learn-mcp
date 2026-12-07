# Quickstart: Step 08 Search by Meaning with pgvector

Run everything from `learn-mcp/step-08-semantic-search-pgvector/` unless a step says otherwise.
Anything that creates a cloud resource, sets a secret, deploys or touches a live branch waits for
the learner's yes.

## 1. A PostgreSQL with pgvector for the tests (once per computer)

1. Download `micromamba` for Windows (64-bit) from the mamba project's GitHub releases into
   `E:\New folder\FDE-HACKATHONE\tools\`.
2. Create the environment outside the repo:
   `micromamba create -y -p "E:\New folder\FDE-HACKATHONE\tools\pg16-pgvector" -c conda-forge postgresql=16 pgvector`
3. Check: `"<that folder>\Library\bin\postgres.exe" --version` says 16, and
   `<that folder>\Library\share\extension\vector.control` exists.
4. In the step folder, create `.env.test` (git-ignored) with
   `PG_BIN=E:\New folder\FDE-HACKATHONE\tools\pg16-pgvector\Library\bin`.

## 2. The step, copied from step 07 (README prompt 1)

1. Copy step 07's source and config, rename every `step-07` to `step-08`, give the step its own
   resources (AGENTS.md, "Copying a step"), and run `npm install`.
2. After a yes: the D1 database `learn-mcp-step-08-auth` with the auth migrations; the Neon branches
   `step-08` (from `step-07`) and `step-08-dev` (from `step-07-dev`); the Hyperdrive configurations
   `learn-mcp-step-08` and `learn-mcp-step-08-saffron`, caching off; the KV namespace
   `learn-mcp-step-08-cache`; and a new `BETTER_AUTH_SECRET` in `.dev.vars`.
3. `.env` points at `step-08-dev`, and `.env.live` at `step-08`.
4. `npm run typecheck` and `npm test` pass before anything new is added.

## 3. The tables

1. `npm run db:migrate:all` applies `0013` and `0014` to both databases on `step-08-dev`.
2. `npm test` runs them on the test databases too.

## 4. The policies and the embeddings

1. The learner creates a Cloudflare API token with Workers AI rights (dashboard, **My Profile**,
   **API Tokens**, **Create Token**, the Workers AI template) and puts it in `.env` and `.env.live` as
   `WORKERS_AI_API_TOKEN`. Claude never sees it.
2. `npm run embed -- --company <the shared fixture or dev company> --policies standard`
3. `npm run embed -- --company saffron-retail --policies saffron`

## 5. Tests and the question set

1. `npm test` (one file at a time on this computer; never two runs at once).
2. `npm run eval:retrieval` with the real model: tune the thresholds until SC-001 and SC-002 hold,
   and record the numbers and the thresholds in NOTES.md.
3. `npm run eval:retrieval -- --embedder test` gives the numbers for `evals/baseline.json`.

## 6. Index and cost

1. On `step-08-dev`, `EXPLAIN` a policy search before `0014`, after it, and with sequential scans
   off for the session; record which plan Postgres chose.
2. Work out storage and Workers AI cost per thousand passages, and record them.

## 7. Deploy and the live checks

1. After a yes: `npm run db:migrate:all:live`, the live sign-ups, `db:seed:live`,
   `db:tenant:saffron:live`, `embed:live` for both companies, `wrangler secret put`, and
   `npm run deploy`.
2. In claude.ai and ChatGPT, as users of both companies:
   - "Can I give a 15% discount to a new customer?" (each company gets its own rule, cited)
   - "What's the weather in Lahore tomorrow?" (abstains)
   - "Do we sell something for keeping vaccines cold?" (products by meaning)
3. `claude.png` and `chatgpt.png` show a cited answer and an abstention, cropped to the chat.
4. Steps 01 to 07 still answer.
