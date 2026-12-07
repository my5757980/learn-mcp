# Contract: Step 08's scripts, test setup and CI

Every script runs from `step-08-semantic-search-pgvector/` with Node's type stripping, as step 07's
do, and prints counts and names only: never a token, a password or a connection string.

## `npm run embed` and `npm run embed:live`

- **Command**: `npm run embed -- --company <company id> --policies <standard|saffron> [--embedder test]`
  (`node --env-file=.env scripts/embed.ts`), and `embed:live` with `.env.live`.
- **Reads**: the owner's connection string for the tenant database the company lives in (step 07's
  `DATABASE_OWNER_URL` or `SAFFRON_DATABASE_OWNER_URL`), `WORKERS_AI_API_TOKEN`, and
  `WORKERS_AI_ACCOUNT_ID` or else Wrangler's account cache.
- **Does**: for each file in `policies/<set>/`, splits the rules, embeds them with `bge-m3` (or the
  test embedder), and replaces that document for the company in one transaction with the company
  set. Then embeds the company's product descriptions that have no embedding yet.
- **Prints**: one line per document (`discounts: 7 passages`), and the number of products embedded.
- **Fails** (exit 1) with a plain message: no token, the company not found, a vector of the wrong
  length, a file with no rules. A failed document leaves its previous version in place.

## `npm run eval:retrieval`

- **Command**: `npm run eval:retrieval [-- --embedder test]` (`node --env-file=.env scripts/eval-retrieval.ts`).
- **Runs**: each question of `evals/retrieval.json` against `step-08-dev` as `stockroom_app` (the
  local Hyperdrive connection string in `.env`), with the company set per transaction and the same
  query as `search_sales_policy`.
- **Prints**: per company and in all, found-in-the-top-three (of 5 and of 10) and correct abstentions
  (of 1 and of 2), each question's rank or abstention, and the threshold used.
- **Exit**: 0, as a report. CI's check is the test below.

## The test setup

- `.env.test` (git-ignored) may set `PG_BIN` (the folder with `initdb` and `pg_ctl`) and
  `TEST_PG_PORT`. `test/global-setup.ts` loads it when present.
- The cluster folder is `learn-mcp-step-08-pg` in the temp folder, and the default port 54332.
- After starting the server, the setup checks that the `vector` extension is available, and
  otherwise stops with: "This PostgreSQL has no pgvector. See quickstart.md, section 1."
- The test config sets the binding `EMBEDDINGS` to `"test"` and the pool's `remoteBindings: false`,
  so no test calls Workers AI.

## `test/retrieval-eval.test.ts`

- Loads both policy sets with the test embedder into the test database, for the shared-tier fixture
  company and `saffron-retail`.
- Asks every question through `search_sales_policy`, as a member of the question's company.
- Fails if found-in-the-top-three or correct abstentions drop below `evals/baseline.json`.

## CI: `.github/workflows/step-08-retrieval.yml`

- **When**: a push or pull request that changes `step-08-semantic-search-pgvector/**` or the workflow.
- **Runner**: `ubuntu-24.04`; installs `postgresql-16` and `postgresql-16-pgvector` with apt; sets
  `PG_BIN=/usr/lib/postgresql/16/bin`.
- **Steps**: checkout; Node; `npm ci`; `npm run typecheck`; `npm test`, which includes the question
  set's test.
- **Secrets**: none.

## Changed while building

- **`npm run embed -- … --all-products`** (2026-12-07) clears and re-embeds every product description
  of the company, for a change of model: without it, the test vectors on `step-08-dev` would have
  stayed beside `bge-m3`'s. Without the flag, only products with no embedding are embedded, as above.
- **The credential for Workers AI**: `WORKERS_AI_API_TOKEN` when set, as above; otherwise Wrangler's
  own sign-in, whose OAuth token has the `ai:write` scope, read from Wrangler's config file when the
  script runs and never printed (the learner's choice, NOTES.md README prompt 4). An expired sign-in
  stops the script with "Wrangler's sign-in has expired. Run any wrangler command once, such as npx
  wrangler whoami, then try again." With neither, the message is "No credential for Workers AI: sign
  Wrangler in (npx wrangler login), or put a Cloudflare API token with Workers AI rights in .env as
  WORKERS_AI_API_TOKEN=…".
- **The account ID**: `WORKERS_AI_ACCOUNT_ID`, Wrangler's account cache, or else the only account the
  credential can see, from Cloudflare's accounts API. Never printed.
- **`npm run eval:retrieval -- --codes`** compares search by meaning with search by words for three
  product-code questions, and prints where two needs in the user's words find their product, for
  `find_products`' threshold.
- **The company is checked** (found in the end-of-step review, T053). `npm run embed` refuses a
  company with no products in its database, before it loads anything: "The company <id> has no
  products in its database, so nothing was loaded. Check the company ID, or load its sales first with
  npm run db:seed." A mistyped ID used to load policies for a company that doesn't exist.
- **`--all-products` embeds before it writes** (found in the end-of-step review, T053). Every
  description is embedded first, and the new vectors are stored in one transaction, so a failed
  embedding leaves the stored ones as they were. It no longer clears them first.
- **`npm run eval:retrieval` uses `search_sales_policy`'s own query** (`POLICY_SEARCH`), twice per
  question: with a threshold of -1 to show the top three, and with the chosen threshold for the
  answer, so the threshold meets the exact similarity, as in the tool (T054). It had a copy of the
  query until the end-of-step review (T053). Its result is unchanged: 10 of 10 found in the top three
  and 2 of 2 correct abstentions at 0.55 with `bge-m3`.
- **A refused credential is named** (found in the end-of-step review, T053): when Cloudflare answers
  the accounts lookup with 401 or 403, the scripts say "Cloudflare refused the credential (HTTP <n>).
  Run npx wrangler login again, or check WORKERS_AI_API_TOKEN in .env." instead of calling the
  account unknown. A credential that sees several accounts asks for `WORKERS_AI_ACCOUNT_ID`.
- **The test server's socket** (found in the end-of-step review, T053): away from Windows, the test
  setup starts PostgreSQL with `-k <cluster folder>`, because Ubuntu's PostgreSQL in CI would put
  its socket in `/var/run/postgresql`, where the runner can't write. The tests use TCP either way.
