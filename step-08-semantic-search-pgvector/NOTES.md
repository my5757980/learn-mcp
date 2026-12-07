# Step 08 notes: Search by meaning with pgvector

**Live MCP server:** https://learn-mcp-step-08.yaseen-fde.workers.dev/mcp

This is Stockroom's multi-tenant server from step 07 with search by meaning added: each company's
sales policies, split into one passage per rule, and its product descriptions, embedded with
`bge-m3` (1,024 numbers) and stored in pgvector columns inside the same Neon databases, under the
same forced row-level security as every other company row. `search_sales_policy` returns up to
three rules with their document and line, or abstains; `find_products` finds products by what the
user needs; admins add or replace documents with `add_policy_document`. A twelve-question set
measures retrieval in every test run and in GitHub Actions. The design is in
`specs/step-08-semantic-search-pgvector/` (spec, plan, research, data model, contracts and tasks).

## README prompt 1: copying step 07

- **The copy**: step 07's 127 tracked source and config files, without its README, NOTES,
  TENANCY.md, screenshots and secret files. Every `learn-mcp-step-07`, `step-07-dev` and `step-07`
  name became step 08's, including the test cluster's folder (`learn-mcp-step-08-pg`). The D1,
  Hyperdrive and KV IDs in `wrangler.jsonc` are placeholders until the live setup, so nothing can
  reach step 07's resources by mistake.
- **`compatibility_date`**: 2026-12-06, not the day the step was made (2026-12-07): the installed
  workerd supports dates up to 2026-12-06, and the tests wouldn't start with the later one.
- **npm 11.20** didn't run three install scripts (workerd, esbuild, core-js-pure) without approval.
  The platform binaries were already installed, and the tests and type check work, so they were left.
- **Neon**: the branches `step-08` (from `step-07`) and `step-08-dev` (from `step-07-dev`), made with
  neonctl after the learner's yes ("Haan, sab karo", 2026-12-07), each with `tenant_saffron`. The
  project now has 9 of the free plan's 10 branches. The owner connection strings went into `.env`
  and `.env.live` without being printed, and `npm run db:connector` gave `stockroom_app` a new
  password on `step-08-dev`.
- **PostgreSQL with pgvector for the tests**: this computer's PostgreSQL 18.1 has no pgvector and
  there is no C++ compiler to build it, and only about 0.7 GB of memory was free, too little for
  Docker Desktop. The learner chose conda-forge's PostgreSQL 16.15 with pgvector 0.8.6, installed with
  `micromamba` into `E:\New folder\FDE-HACKATHONE\tools\pg16-pgvector`, outside the repo, with no admin
  rights. The git-ignored `.env.test` names it (`PG_BIN`), and the test setup reads it, checks that the
  server has pgvector, and creates the extension in `template1` as the cluster's superuser, because
  pgvector isn't a trusted extension and `stockroom_owner` isn't a superuser (on Neon the owner can
  create it). The test server's port is 54332, beside step 07's 54331.
- **Step 07's suite on PostgreSQL 16**: 42 files, 688 tests, all passed, one file at a time. The
  first run failed in most files because `vitest.config.ts` still pointed the bindings at port 54331;
  after that fix the 28 affected files passed.

## README prompt 2: the plan

The spec, plan, research (R1 to R16), data model, contracts and tasks are in
`specs/step-08-semantic-search-pgvector/`. Decisions worth knowing:

- Two companies have policies: a shared-tier one (`standard`) and Saffron Retail Group (`saffron`,
  the dedicated tier), so both tiers are searched. A new customer's discount is capped at 10% in one
  and 5% in the other, so the same question finds a different rule in each.
- One threshold per model, not one in all (an amendment to FR-013): `bge-m3` and the test embedder
  score on different scales.
- The test embedder is a deterministic hashed bag of words, so the tests and CI need no network or
  Cloudflare login. It matches words, not meaning, so the real numbers come from `bge-m3`.

## README prompt 3: pgvector and the passages

- **Migration 0013** enables the `vector` extension and adds `policy_documents` (one row per
  document) and `policy_passages` (one row per rule, with `line` and `embedding vector(1024)`), the
  company first in every key, and a cascade from a document to its rules. Products get `description`
  (one sentence for each of the demo catalog's 27 products, written in the migration) and
  `description_embedding`. Both new tables have row-level security forced with step 06's
  `company_rows` policy, and the owner's `TRUNCATE` revoked.
- **New rights for `stockroom_app`**: `INSERT` and `DELETE` on both tables and `UPDATE (title,
  updated_at)` on documents, because `add_policy_document` replaces a document whole. It still can't
  update a rule in place, move a row to another company or write a product's embedding.
- **The seed** copies each product's description too, so a company seeded later has them.
- **Tests first**: the new `test/policy-tables.test.ts` (extension, keys, cascade, 1,024 numbers,
  comments, the 27 sentences) and step 06's `connector-role`, `row-level-security` and `data-matrix`
  extended to the two tables failed before the migration existed, then passed: 6, 23, 28 and 30
  tests, with `seed` at 11.
- **Applied to `step-08-dev`**: `npm run db:migrate:all` applied 0013 to `neondb` and
  `tenant_saffron`, where Neon's owner created the extension (pgvector 0.8.7 on Neon).

## README prompt 4: the embeddings

- **`embed()`** (`src/retrieval/embed.ts`) calls `@cf/baai/bge-m3` through the `AI` binding with up to
  16 texts a call, and fails loudly with `EmbeddingError` unless it gets one vector per text, each with
  exactly 1,024 finite numbers. With the binding `EMBEDDINGS` set to `"test"` it uses the test
  embedder instead. The test config sets that and the pool's `remoteBindings: false`, so no test
  reaches Cloudflare.
- **The question and the passages must come from the same model**: each model places text in its own
  space of numbers, so a question embedded by one model is meaningless next to rules embedded by
  another, even with the same number of dimensions.
- **The policies**: `policies/standard/` and `policies/saffron/`, a discount, returns and credit
  terms document each, six numbered rules apiece.
- **`npm run embed`** splits each document into rules, embeds them (with `bge-m3` through the REST API
  and `WORKERS_AI_API_TOKEN`, or `--embedder test`), replaces each document for the company in one
  transaction, and embeds the products' descriptions. The company's tier record says which database
  it lives in, as in the Worker's router. With the test embedder on `step-08-dev`: 18 rules and 27
  products for each of the demo company and Saffron.
- **Tests first**: `split`, `test-embedder` and `embed` failed (no module) and then passed: 6, 3 and
  6 tests.
- **The credential for Workers AI**: the learner asked Claude to handle it ("ya bhii tum hii karoo",
  2026-12-07). Instead of making a new API token in the dashboard, which would pass through Claude,
  the scripts use Wrangler's own sign-in: its OAuth token has the `ai:write` scope, and the scripts
  read it from Wrangler's config file when they run. No new long-lived token exists anywhere, and
  nothing is stored or printed. A `WORKERS_AI_API_TOKEN` in `.env`, as the README describes, still
  comes first if one is set. The account is the only one the sign-in sees.
- **With bge-m3 on `step-08-dev`**: `npm run embed` replaced the test vectors of both companies'
  18 rules, and `--all-products` (added for a change of model) re-embedded their 27 products.

## README prompt 5: search that cites or abstains

- **`search_sales_policy`** takes only the question (3 to 500 characters), embeds it, and runs one
  fixed query through `withTenant` for the connection's company: the three nearest rules, kept only
  at or above the model's threshold. Each comes with its document, title, line, text and similarity;
  the text summary cites `discounts.md line 2` and quotes the rule as data. Below the threshold, or
  for a company with no policies, it abstains with "The company's policies don't cover this question.
  Tell the user so, and suggest asking their manager."
- **`find_products`** takes the need (3 to 300 characters) and returns up to five of the company's
  products whose descriptions are closest, or none and "No product's description is close enough to
  that need."
- **An embedding failure** gives a retryable message with a reference, and a log line that starts
  with the company. Each tool's work is a function that takes its embedder, so a test can hand it one
  that fails.
- **Isolation**: attempt 10 of the cross-tenant suite, in both directions, asks for a rule and a
  product only the other company has, and gets none of them; a document added by the caller's admin
  lands only in the caller's database; and Saffron's rules are only in its own database. Step 06's
  query check now runs both searches with the rules on and off: the same answers.
- **Tests**: `search-sales-policy` failed 7 of 7 before the tool existed, then passed. The
  `find-products`, `add-policy-document` and `retrieval-errors` tests were written before the tools,
  but their first run came after the code was in place. Then 4, 6 and 5 passed. The contract,
  strict-input and capabilities tests now list fifteen tools; the contract test allows the three
  embedded text inputs with their length limits. The cross-tenant suite has 26 tests and the query
  check 66.

## README prompt 6: admins add documents

`add_policy_document` checks the caller's role and the limits (at most 50 rules, 20,000 characters,
1,000 characters a rule) before it embeds anything, then embeds every rule, then deletes the old
rules, updates the document row and inserts the new rules in one write transaction. A member is
refused with "Only company admins can add policy documents. Your role in this company is member."
A test with a counting embedder shows a refused call embeds nothing, and a failing embedder leaves
the previous version unchanged.

## README prompt 7: measuring retrieval

- **The question set**: `evals/retrieval.json`, twelve questions, six per company: five answered by
  the policies, each with its document and line, and one off-topic. `evals/score.ts` counts
  found-in-the-top-three and correct abstentions for both the CI test and the measured run.
- **With the test embedder** (`test/retrieval-eval.test.ts`, every test run): found in the top three
  5 of 10, correct abstentions 2 of 2. It misses the questions that share no words with their rule,
  as expected of an embedder that only matches words. `evals/baseline.json` holds 5 and 2, and the
  test fails below them.
- **With bge-m3** (`npm run eval:retrieval` on `step-08-dev`, threshold 0.55): found in the top
  three 10 of 10, correct abstentions 2 of 2, so SC-001 (at least 9 of 10) and SC-002 (both
  abstentions, at most one wrong one) hold. 8 expected rules came first and 2 second. Every expected
  rule scored 0.620 to 0.847, and the off-topic questions' best rules 0.369 to 0.382, so any threshold
  from about 0.39 to 0.62 gives the same score. 0.55 keeps a margin of 0.07 below the weakest hit and
  about 0.17 above the off-topic questions: a question near a topic but not covered is more likely to
  abstain than to get the closest wrong rule.
- **Search by words for product codes** (`npm run eval:retrieval -- --codes`, bge-m3): "Is P-05 still in
  our catalog?", "What is product P-12?" and "Tell me about P-27." were found 0 of 3 by meaning (no
  product reached the threshold) and 3 of 3 by words. So `find_products` now matches a code written in
  the need exactly, and lists it first with similarity 1 and "P-05 matched by its code" in the message.
  The codes are taken from the need with a fixed pattern and compared for equality, never read as a
  pattern. Its test failed first and then passed; the query check runs the lookup too (68 tests).
- **The product threshold**: two needs in the user's words found their product first with bge-m3,
  "something to clean hands when there's no water" (hand sanitizer, 0.70; hand wash next, 0.61) and "a
  gift for relatives visiting for Eid" (dates gift box, 0.653), while the weak matches scored 0.46 to
  0.53. The threshold went from 0.5 to 0.6.
- **A planted regression**: the test embedder's threshold set to 0.99 made the test fail ("expected 0
  to be greater than or equal to 5"); restored, it passed (SC-005).
- **CI**: `.github/workflows/step-08-retrieval.yml` runs on every push or pull request that touches
  the step: PostgreSQL 16 and `postgresql-16-pgvector` from apt, `npm ci`, the type check and the
  whole suite, with no secret.

## README prompt 8: indexes and cost

- **Before the index** (step-08-dev, as `stockroom_app` with the company set, 18 rules visible):
  Postgres read the company's rules through the primary key (its first column is `org_id`) and kept
  the nearest three with a top-N sort: 0.34 ms.
- **After migration 0014** (HNSW with `vector_cosine_ops` on both embedding columns): a sequential
  scan of the small table, 0.23 ms. With sequential scans turned off, it still chose the primary key,
  not the HNSW index.
- **Why**: the first query sorted by distance and then by document and line, and joined the
  documents inside that order, and an HNSW index can only serve a plain `ORDER BY embedding <=> …
  LIMIT k`. Both searches were rewritten: the nearest rows first, in that plain shape, then the
  threshold and the title. The answers are the same, because a row above the threshold is nearer
  than every row below it. The tests passed again. At this size the company's primary key is still
  the cheaper path; as the owner, with no company filter and sequential scans off, the same kind of
  query used `policy_passages_embedding_hnsw` (`Order By: (embedding <=> …)`), 0.19 ms.
- **When the index starts to matter**: with thousands of rules a company, when reading every one of
  the company's rules costs more than walking the graph. The company filter is then applied after the
  index scan, which pgvector 0.8's iterative scans handle.
- **Storage**, measured on step-08-dev: a rule's vector takes 4,100 bytes and its text about 92 (17
  words). So 1,000 rules take about 4.3 MB of table, and about as much again for the HNSW index: about
  9 MB. Neon's free plan has 0.5 GB per project.
- **Workers AI**, from its pricing page (updated 2026-11-18): `bge-m3` costs 1,075 neurons ($0.012)
  per million input tokens, and 10,000 neurons a day are free on both Workers plans ($0.011 per 1,000
  neurons beyond that, on Workers Paid). A rule of 17 words is about 22 tokens, so 1,000 rules are about
  22,000 tokens: about 24 neurons, or $0.00026 at the paid price. The free allowance covers
  about 400,000 rules, or several hundred thousand questions, a day.

## README prompt 8, continued: deploy and live checks

- **The yes.** The learner answered the live setup question with "haaaa dal dooo ya bhii tum hii
  karoo naaa" (2026-12-07): yes to the setup, and Claude handles the Workers AI credential too (see
  README prompt 4).
- **The resources**, all step 08's own:
  - The D1 database `learn-mcp-step-08-auth` (the account's fifth), with both sign-in migrations
    applied remotely, and the KV namespace `learn-mcp-step-08-cache`.
  - The Hyperdrive configurations `learn-mcp-step-08` and `learn-mcp-step-08-saffron`, caching off,
    made by `npm run db:connector:live`, which gave `stockroom_app` a new password on the `step-08`
    branch first.
  - A new `BETTER_AUTH_SECRET`, generated and piped straight into `wrangler secret put`, never
    printed.
- **The live migrations**: `npm run db:migrate:all:live` applied 0013 and 0014 to `neondb` and
  `tenant_saffron` on `step-08`. Every tenant database has the same 14 migrations.
- **The deploy**: version `3f9d33d7`, 4,084 KiB (731 KiB gzipped), Worker startup 145 ms. Without a
  token, `/mcp` answers 401 with its own sign-in pointer, and steps 01 to 07 still answer (01 to 03
  list their tools, 04 to 07 answer 401 with their own pointers), so SC-008 holds.
- **The live data**:
  - Two made-up accounts signed up through the live pages with the check script: Shared Admin and
    Saffron Admin, each with a personal company. Their addresses and passwords are only in a
    scratchpad file, never printed.
  - `npm run db:seed:live -- <Shared Admin's company>` copied the demo sales: 5 categories, 27
    products, 32 customers, 200 orders and 400 order lines.
  - `npm run db:tenant:saffron:live -- --admin-email <Saffron Admin's address>` made Saffron Admin
    the admin of `saffron-retail` in the new D1. Its tenants row and its 201 orders were already on
    `step-08`, which was branched from `step-07`, so nothing was copied.
  - `npm run embed:live -- … --all-products` embedded each company's 18 rules and 27 product
    descriptions with `bge-m3`.
- **Checked with the script first**, as each company's admin, through the live sign-in pages:
  - The same question, "What is the biggest discount I can give a new customer?", found "at most 10%"
    (discounts.md line 2, 0.684) for Shared Admin's company, and "at most 5%" (line 2, 0.680) for
    Saffron Retail Group: each company's own rule, from its own database.
  - "What is our policy on parental leave for employees?" abstained.
  - "something to clean hands when there is no water" found P-27, the hand sanitizer (0.701), then
    P-19, the hand wash (0.605); "Is P-05 still in our catalog?" found P-05 by its code.
- **claude.ai** (T049):
  - **Connecting.** **Plugins**, **Add**, **Add custom connector**, the `/mcp` address, named "Stockroom
    step 08". claude.ai found OAuth and used its own client document (CIMD), asking for `sales
    offline_access`. Shared Admin signed in (one company, so no company page) and pressed **Allow**.
  - **The chat.** Model Haiku 5.5, permission mode Auto. For the first prompt only Stockroom step 08
    was on: steps 01, 02 and 04 to 07 and Claude in Chrome were switched off (step 03 was already
    off), then back on afterwards.

  | Prompt | Tool calls | Result |
  | --- | --- | --- |
  | "What's the biggest discount I can give a new customer on their first order? And what's our policy on parental leave for employees? Cite the policy document and line for anything you find." | `search_sales_policy` twice | Up to 10% off list price, in discounts.md line 2, with line 5's extra 2% volume discount and a note to confirm with a manager before quoting 12%. Parental leave: not found; the policies cover discounts, returns and credit terms, so ask your manager or HR. |
  | "Which of our products would suit a customer who needs to clean their hands where there's no water?" | `find_products` | P-27, Hand Sanitizer 500ml, "the only product close enough to the need". |
  | The six questions of the question set for this company, in one prompt, one search each | `search_sales_policy` six times | All six right: discounts.md lines 2 and 3, returns.md line 3, credit-terms.md line 3, credit-terms.md line 5 (and line 6), returns.md line 4 (and line 7), and the weather question not covered. |

- **ChatGPT** (T049):
  - **Connecting.** **Plugins**, **Add**, **Add custom MCP server**: the name "Stockroom step 08", a
    one-line description, the `/mcp` address and OAuth, then the risk checkbox and **Create as a
    plugin**. ChatGPT asked for `openid email offline_access sales`. Saffron Admin signed in, and the
    company page offered "Saffron Admin's company" and "Saffron Retail Group".
  - **A failed first try.** After Saffron Retail Group was chosen, the page said "Could not connect"
    (400), with no log line saying why, and the plugin's **Connect** button stayed disabled. The page
    answers that when Better Auth refuses to make the company active or to go on to consent. Step
    07's ChatGPT checks went through the same page, so it was retried: the plugin was uninstalled and
    installed again, and this time the company page, the consent page (naming Saffron Retail Group)
    and **Allow** went through, and the popup closed itself. The cause is still unknown; this is in
    the known limits.
  - **The chat.** Each prompt started with **@Stockroom step 08**. The permission was ChatGPT's
    default, "Allow low-risk tools"; every call was read-only, so it asked nothing.

  | Prompt | Tool calls | Result |
  | --- | --- | --- |
  | The same discount and parental leave prompt as in claude.ai | `search_sales_policy` twice | From Saffron Retail Group's policies: at most 5% off the list price, document `discounts`, line 2, and line 7's extra 3% for bulk orders. Parental leave: "Policy not found", ask your manager or HR. |
  | The same product prompt | `find_products` | P-27, Hand Sanitizer 500ml (0.687), with P-19, the hand wash, as an alternative that needs water. |

- **Proof.** `wrangler tail` showed every call: claude.ai's 9 (8 `search_sales_policy`, 1
  `find_products`) through IAD, and ChatGPT's 3 (2 and 1) through SYD.
- **Timing (SC-006).** The 8 policy searches from claude.ai took 938 to 1,074 ms on the server, all
  within 2 seconds: 8 of 8. ChatGPT's two took 1,792 and 2,004 ms, through Sydney, far from Neon in
  US East. The time is mostly the embedding call and the trip to Neon; the query itself takes under
  a millisecond (README prompt 8).
- **SC-009.** In both clients: a cited answer, an abstention, and a product found by meaning. Each
  company's own rule: 10% for Shared Admin's company in claude.ai and 5% for Saffron Retail Group in
  ChatGPT, and both, for the same question, in the script check.
- **Screenshots.** `claude.png` is Shared Admin's first chat: the two searches, the 10% rule with
  discounts.md line 2, and parental leave not found. `chatgpt.png` is Saffron Admin's: the 5% rule
  with line 2, and parental leave not found. Both are cropped to the chat.
- **The test browser** reached `*.workers.dev` through Cloudflare's DNS (1.1.1.1) for the sign-in
  pages, as in earlier steps, and was set back to its own DNS afterwards.

## Mistakes and how they were fixed

- **Shared test helpers edited during a background run.** While the whole suite ran, Claude changed
  `test/global-setup.ts` and two shared helpers. The edits were saved aside, the originals put back
  until the run ended, then the edits applied again and the 28 affected files run again: all passed.
- **The test port** in `vitest.config.ts` still pointed at step 07's 54331, so most files failed in
  the first run on PostgreSQL 16. It now reads `.env.test` and defaults to 54332.
- **The compatibility date** was the day of the copy, 2026-12-07, one day newer than the installed
  workerd supports. It is 2026-12-06, with a comment.
- **The searches didn't use the HNSW index**, because of their sort order and join. Rewritten in the
  shape an index can serve (README prompt 8).
- **A cost ten times too high**: a first draft of these notes called 24 neurons "a quarter of a
  cent"; it is $0.00026.
- **Backslashes lost through the shell**: twice, a regular expression written into a file through a
  quoted shell command lost its backslashes. Reading the line back caught both before any test ran.
  It happened once more during the review, in a throwaway search script outside the repo, so scripts
  with backslashes are now written with the file tool, never through the shell.
- **The live Hyperdrive setup stopped halfway**: the copy gave the Saffron binding the placeholder ID
  `…0001`, and `db:connector:live` creates a configuration only for an all-zero ID, so it tried to
  update one that didn't exist. With the first configuration's real ID set and the second back to
  zeros, the rerun (safe by design) made it.
- **The account ID and the old vectors**: `npm run embed` with `bge-m3` first stopped because
  Wrangler's account cache wasn't in the step folder (the scripts now ask Cloudflare for the only
  account), and it embedded no product, because every product already had a test vector (hence
  `--all-products`).
- **A test run stopped for memory**: the harness stopped a background run of the whole suite when
  the computer ran low on memory. The learner chose to run it in the foreground, in parts, one file
  at a time.
- **Step 07's two contracts were committed as zeros.** While fixing the review's ninth finding,
  `specs/step-07-multi-tenancy/contracts/mcp-tools.md` and `pages.md` turned out to be zero bytes
  except for their last "Changed while building" notes, in commit `8651a88` too. Their text was
  rebuilt from the session record: the original files plus every recorded change, replayed in order,
  which matches every earlier read of them; the surviving notes were then put back after it. The
  cause wasn't found: the files were already zeros when those notes were added on 2026-12-07, and no
  recorded command wrote zeros. The zeroed files were also 192 and 1,116 bytes longer than the
  rebuilt text, which no recorded change explains, so the learner may want to read both once. No
  other text file in the repo has a zero byte, and the hand-off now checks for them.

## End-of-step review

### Round 1: Claude (T053)

Done on 2026-12-07 by a second Claude agent that read the code, the spec and the contracts fresh,
review only, without running anything. It found **no cross-tenant leak**, and nine findings. Each was
checked in the code first; all nine were real and are fixed, test first where a test could show the
bug:

| Finding | The fix | The proof |
| --- | --- | --- |
| 1. CI's PostgreSQL couldn't start: Ubuntu's build puts its socket in `/var/run/postgresql`, where the runner can't write | Away from Windows, the test setup gives PostgreSQL `-k <cluster folder>` | Passed: the first GitHub Actions runs after the push, on 2026-12-07 (Ubuntu, PostgreSQL 16 with pgvector, `npm test` in 89 s) |
| 2. `describe_schema` said 0 rows for both policy tables | They are in its row counts | Its test now loads one document with two rules: failed first (0, not 1), passes now |
| 3. Two replaces of one document at the same moment, such as a retry: the second failed with a duplicate key | The document row is written first, which makes the second wait for the first and then replace it whole | New `test/store.test.ts`: failed first ("duplicate key value violates unique constraint"), passes now |
| 4. The splitter dropped wrapped lines, an indented paragraph after a blank line, and the title behind a byte order mark | Wrapped and indented lines join their rule; headings and other text end it; the mark is ignored | Two new tests in `test/split.test.ts`: failed first, pass now. The six policy files split as before |
| 5. `npm run embed` loaded policies for a mistyped company | It refuses a company with no products, before loading anything, with exit 1 | A run with `--company no-such-company` stopped with the new message |
| 6. `--all-products` cleared the embeddings before embedding, so a failure left none | It embeds every description first, then stores them in one transaction | Read in the code; the script has no test |
| 7. A vector of zeros gave NaN similarities, which rank above any threshold | It is refused like any other unusable vector | New test in `test/embed.test.ts`: failed first, passes now |
| 8. The eval script searched with its own copy of the query; a refused credential was reported as an unknown account; research R3 still rejected Wrangler's sign-in | The eval uses `search_sales_policy`'s own query; a 401 or 403 is named; R3 has a change note | The real-model run on `step-08-dev` is unchanged: 10 of 10 in the top three, 2 of 2 abstentions at 0.55 |
| 9. Six comments cited step 08 contract files that don't exist | They cite step 07's contracts | Every contract path in `src/`, `test/`, `scripts/` and `db/` now exists |

What it checked and found clean: the three tools take the company only from the tenant context, with
strict inputs and no company or person field; migration `0013` forces row-level security with `USING`
and `WITH CHECK` on both tables, with the company in every key; all three searches filter on the
company; the product-code pattern is bounded; passage and product text reach the model marked as
data; the Wrangler token is never printed and goes only to `api.cloudflare.com`; the tools' names,
annotations, limits and output shapes match the contract. It also noted that the cross-tenant search
test can't fail on the dedicated side, whose database holds only Saffron's rows; routing has its own
tests, so no change.

### Round 2: a second AI, Codex (T054)

Done on 2026-12-07 with the learner's yes, by Codex CLI 0.162.1 (OpenAI) with the model `gpt-6-luna`
at high reasoning effort, after round 1's fixes and without Claude's review or grades (that part of
these notes was left out of what it read). It ran read-only, in an empty folder, without the user's
Codex settings or rules, and with its shell, browser, computer, web, app and plugin tools turned off.
It got 164 files in its prompt: what git would add from this folder, the two contracts and the CI
workflow, except the lockfile, the generated types, the bootcamp's README, the images and the secret
files, with most rows of the generated data migrations left out. The bundle was checked first: no
connection string but a test's made-up one, no account ID, token or private address.

| Area | Codex's grade | Its evidence |
| --- | --- | --- |
| Correctness | 8 / 10 | The retrieval flow, the per-call transactions, the vector checks, the replace and the evaluation fit together; but see the rounding. |
| Security and tenant isolation | 9 / 10 | Forced row-level security, the company in every key and every query, and the company and role from the guarded context; the tests cover both kinds of database. |
| Clarity | 8 / 10 | The contracts and these notes explain the limits, thresholds and trade-offs; but see the CI paths. |

- **Fixed, test first: the rounding (medium).** Both searches rounded the similarity to three
  decimals before the threshold and the order, so a rule at 0.5496 passed a threshold of 0.55, and
  rows that rounded to the same number came back in document or code order. Now the threshold and
  the order use the exact distance, and only the number returned is rounded. The new
  `test/search-boundary.test.ts` (rules and products, with vectors at exact similarities) failed
  first and passes now. The nearest-first shape is unchanged, and EXPLAIN on `step-08-dev`, read-only
  with sequential scans off as in README prompt 8, still shows `policy_passages_embedding_hnsw` and
  `products_description_embedding_hnsw` serving it. `npm run eval:retrieval` now asks the query
  with the threshold too, so it measures exactly what the tool does: still 10 of 10 and 2 of 2.
- **No change: the CI paths (medium).** The workflow runs when the step folder or the workflow
  changes, not when only the contracts change. That is what `contracts/scripts-and-ci.md` says, and no
  test reads the contracts, so a contract-only change can't change a result.

### The grades after both rounds

| Area | Grade | Why |
| --- | --- | --- |
| Correctness | 9 / 10 | All tests pass and the type check is clean; with `bge-m3` the question set finds 10 of 10 and abstains 2 of 2; both reviews' findings are fixed, most test first. The known limits below remain. |
| Tenant isolation | 9 / 10 | Both new tables are under forced row-level security with the company in every key, the company comes only from the token, the cross-tenant search test passes for both tiers, and neither review found a leak. |
| Clarity | 9 / 10 | The contracts' "Changed while building" notes match the code, and the comments say why. |

### The last test run and the redeploy (T055)

- **The type check**: clean.
- **The full suite**, one file at a time, after round 1's fixes: 53 files, 763 tests passed, in
  1,942 seconds (about 32 minutes), on 2026-12-07. The first pass listed only the top folder's files;
  the count found `test/tenancy/`'s two, and they ran after (32 tests, both passed).
- **After round 2's fix**: the type check again, the new `test/search-boundary.test.ts`, and every
  file that reaches the two changed queries, one at a time: 11 files, 198 tests, all passed. That
  makes 54 files and 765 tests.
- **The redeploy**, with the learner's yes, on 2026-12-07, after both rounds' fixes: version
  `4f5c709e-11a5-4b48-9c89-63e998f97ae8`, a startup time of 129 ms, 4,084.48 KiB (730.73 KiB
  gzipped).
- **After it**, by script as the made-up Shared Admin: `search_sales_policy` answered the
  new-customer discount question with discounts.md line 2 (10%, similarity 0.684) first, and
  `describe_schema` listed `public.policy_documents` with 3 rows, where it said 0 before the fix.

### The README's submission checklist

| Item | Status |
| --- | --- |
| The fork is synced with the bootcamp repo | Checked at hand-off. |
| All code is in `step-08-semantic-search-pgvector/` and pushed | Done on 2026-12-07, by Claude at the learner's request: the step, its spec, the prompt records and the CI workflow in one commit, tagged and pushed to the fork; step 07's two restored contracts in their own commit just before. |
| No secrets are committed | Clean before the review (T052), and again at hand-off: no secret, private detail or zero byte in any file committed. |
| Deployed to the learner's own Cloudflare account, and `/mcp` works | Done, and deployed again with both reviews' fixes. |
| `evals/retrieval.json` runs in CI, and NOTES.md has found-in-the-top-three, abstentions and the threshold | Done: `.github/workflows/step-08-retrieval.yml` runs it with the test embedder on every push that changes the step (and on a pushed tag). Its first runs, on 2026-12-07 for the commit tagged `step-08-done`, passed: the type check, then `npm test` in 89 s. The `bge-m3` numbers and the 0.55 threshold are in README prompt 7. |
| Tenant isolation: forced row-level security on passages and embeddings, and a test that one company's search never returns another's passage | Done: `test/policy-tables.test.ts` (forced rules on both tables) and test 10 of `test/tenancy/cross-tenant.test.ts` (search by meaning, both tiers), 26 of 26 passing. |
| It works in claude.ai or Claude Desktop | Done, in claude.ai. |
| It works in ChatGPT | Done. |
| Project defence recorded, and its link in NOTES.md | The learner's: see "Project defence" below. |
| Screenshots `claude.png` and `chatgpt.png`: a cited answer and an abstention in each | Done, cropped to the chats. |
| NOTES.md starts with the live `/mcp` URL | Done. |
| The Reflection | Done: the learner's three lines, below. |
| Tagged `step-08-done` and pushed | Done on 2026-12-07. |
| Submitted through the form | Later: once, after the last step, before 13 Dec. |

## How to run and test

From `step-08-semantic-search-pgvector/`:

- `npm install`, then copy `.dev.vars.example` to `.dev.vars` with a new `BETTER_AUTH_SECRET`, and
  `.env.example` to `.env` with the owner URLs of `step-08-dev` and the local Hyperdrive strings
  (`npm run db:connector` prints how).
- The tests need PostgreSQL with pgvector: name its `bin` folder in `.env.test` as `PG_BIN`
  (quickstart.md, section 1). Then `npm run typecheck`, and `npm test`, or `npx vitest run <file>` one
  file at a time on a small computer. Never two test runs at once: they share the test database.
- `npm run embed -- --company <company id> --policies <standard|saffron> [--embedder test]
  [--all-products]` loads a company's policies and product embeddings on `step-08-dev`, and
  `embed:live` on `step-08`. The credential is `WORKERS_AI_API_TOKEN` in `.env`, or else Wrangler's
  own sign-in.
- `npm run eval:retrieval [-- --embedder test] [--threshold <x>] [--codes]` measures the question set
  on `step-08-dev`.
- Step 07's scripts are unchanged: `db:migrate:all`, `db:connector`, `db:seed -- <company id>` and
  `db:tenant:saffron -- --admin-email <address>`, each with a `:live` twin for the `step-08` branch.
- `npm run dev` serves the Worker on http://localhost:8787, for the MCP Inspector at `/mcp`, and
  `npm run deploy` publishes `learn-mcp-step-08`, only with the learner's yes.

## Known limits

- **The company filter comes after an HNSW scan**, so with many companies a search could return
  fewer than three of the company's own rules; pgvector 0.8's iterative scans address that. At this
  size the company's primary key is used instead.
- **A small question set**: twelve questions show the threshold's margin with `bge-m3` (10 of 10, 2 of
  2), not how it does on every question a seller might ask. Adding real questions from users is the
  way to grow it.
- **The test embedder matches words, not meaning**: CI guards against regressions in the code, and
  the real numbers come from `npm run eval:retrieval` with `bge-m3`.
- **Product codes are matched by words; names are not.** A misspelled code finds nothing by its code.
- **Product descriptions** are the same sentence in every company, from the shared demo catalog.
- **The scripts' credential**: with no `WORKERS_AI_API_TOKEN`, they use Wrangler's sign-in, which has
  every right Wrangler has, not only Workers AI. It is read when the script runs and never stored or
  printed, but a narrow API token is the safer choice for a team.
- **ChatGPT's first connection failed once** with "Could not connect" after the company page, and
  the page logs nothing about why; the retry worked. A log line with the failing step and its status
  would show the cause next time.
- **Distance**: ChatGPT's calls ran in Sydney and took 1.8 to 2.0 seconds, against about 1 second
  from claude.ai near Neon in US East.
- **Versions**: the tests run on PostgreSQL 16 with pgvector 0.8.6, Neon on 18 with 0.8.7, and CI on
  Ubuntu's PostgreSQL 16 and pgvector.
- **Step 07's limits carry over**, such as the invitation link being the only proof of an address,
  and both databases sharing one branch's compute.

## Credits

- **Neon**: the branches `step-08` and `step-08-dev`, each with `tenant_saffron`, were made with
  Neon's command-line tool after the learner's yes. Only the learner deletes branches, in the Neon
  Console.
- **Cloudflare**: Claude created the D1 database `learn-mcp-step-08-auth`, both Hyperdrive
  configurations and the KV namespace, set the secret and deployed the Worker, after the learner's
  yes. Workers AI's `bge-m3` makes the embeddings.
- **The test database**: PostgreSQL 16 and pgvector from conda-forge, installed with micromamba
  outside the repo.
- **The code, the tests and these notes**: written by Claude in Claude Code, from the spec, plan and
  tasks in `specs/step-08-semantic-search-pgvector/`, which the learner approved.
- **The data**: the policies and the product sentences were written for this step, and the sample
  sales are step 05's made-up demo data. Every name in them is made up, and so are the test accounts.

## Practice questions

Optional and not graded. The learner's own answers to the README's practice questions can go here.

## Project defence

Step 08 is a milestone, so the learner records a defence of up to five minutes: it works, one tool
end to end, one tenant-isolation decision, one change made. The link will go here.

## Reflection

- What I learned: Embeddings live in the same Postgres tables under the same row-level security, so
  search by meaning needs no second database and no second set of tenant rules.
- What was hard and how I got past it: bge-m3 found 0 of 3 questions that named a product code, so I
  added an exact search by code beside it, which found 3 of 3.
- What I will learn next on my own: Re-ranking the top matches with a second model, to raise
  precision.
