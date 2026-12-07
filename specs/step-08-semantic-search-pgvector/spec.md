# Feature Specification: Step 08 Search by Meaning with pgvector: Answers That Cite or Abstain

**Feature Branch**: `main` (no feature branch; constitution, Spec-Driven Workflow)
**Created**: 2026-12-07
**Status**: Draft
**Input**: User description: "Step 08 of the learn-mcp bootcamp: step-08-semantic-search-pgvector (search by meaning with pgvector on Neon: copy step 07 into step-08-semantic-search-pgvector as its own Worker learn-mcp-step-08 with its own resources; a migration that enables the vector extension and adds policy_documents and policy_passages (org_id, document_id, line, content, embedding vector(1024)) with the company in every key, plus a description column on products (one plain sentence per sample product) and a description_embedding vector(1024) column, all under forced row-level security with USING and WITH CHECK policies exactly like step 06, applied to every tenant database (the shared database and the dedicated-tier company's own database) with the step 07 migration script; the Workers AI AI binding and an embed() helper for @cf/baai/bge-m3 that fails loudly unless every vector has 1,024 numbers, with a deterministic test embedder chosen by an environment variable and remote bindings off in the test config so unit tests and CI need no network; short sales policies for two companies (discounts, returns, credit terms, as numbered rules, one company's discount limit lower than the other's) loaded by npm run embed, which runs on the learner's machine with a Workers AI API token kept in a git-ignored file under a name Wrangler doesn't read (WORKERS_AI_API_TOKEN); a read-only search_sales_policy tool that embeds the question and returns up to three of the signed-in company's nearest passages with document, line and similarity, inside the per-transaction company context and never from tool input, or abstained: true with a message telling the model to say the policies don't cover it when nothing is above a threshold; a read-only find_products tool that searches product descriptions by meaning for the company; an admin-only add_policy_document tool that splits a document into one passage per rule, embeds them through the AI binding and replaces the previous version of that document for the company in one transaction, with clear errors for members and too-large documents; evals/retrieval.json with twelve questions, six per company (five answered by the policies, one off-topic), each with the expected document and line or abstain, and npm run eval:retrieval reporting found-in-top-three and correct abstentions with the real model, run in CI with the test embedder so CI fails if either drops; search by words tried beside search by meaning for three product-code questions, with hybrid search added only if the question set shows it helps; EXPLAIN with and without an HNSW index and a storage and Workers AI cost estimate per thousand passages; and a test that one company's search never returns another company's passage, as part of the step 07 cross-tenant suite), as described in learn-mcp/step-08-semantic-search-pgvector/README.md, building on step 07's live multi-tenant server (...) for the client Stockroom. Step 08 is a milestone step with a defence video in the learner's own voice."
**Source**: `step-08-semantic-search-pgvector/README.md`: Stockroom's ask, Learn first, Why this step matters, What you will learn, What you will build, Key concepts, the eight prompts, Testing targets and the Submission checklist. Its Practice questions section was not read: those questions are the learner's own. On 2026-12-07 the fork had every commit of the bootcamp's main (`62e9a64`), so nothing needs syncing first.
**Decisions taken before writing**: none were asked. Where the README leaves a choice, the spec takes a reasonable default and lists it under Assumptions, so the plan can change it.
**Decision after writing** (the learner's answer, 2026-12-07): the tests get pgvector from conda-forge's PostgreSQL 16 with pgvector, installed in a folder on drive E: without admin rights or Docker, because this computer's PostgreSQL 18 has none and only 0.7 GB of memory is free.

## User Scenarios & Testing *(mandatory)*

Stockroom's customers keep asking questions their tables can't answer: discount rules, return
policies, credit terms, what the catalog says about cold storage. In this step the server answers
them from each company's own documents. Every answer can be checked, because each passage comes
with its document and line. When nothing in the documents is close enough, the server says so
instead of offering the closest wrong rule.

The people involved are the same as in step 07: a **member** or an **admin** of a company, working
in Claude or ChatGPT through a connection bound to one company, and the **learner**, Stockroom's
FDE, who builds, measures and deploys the step. Two companies have policies: a shared-tier company
and Saffron Retail Group, the dedicated-tier company with its own database.

### User Story 1 - A policy question in the person's own words gets the rule, with its source (Priority: P1)

A member asks a policy question the way people talk ("can I give a 15% discount to a new
customer?"). The server finds the rules closest in meaning in that member's company's policies and
returns them with their document and line, so the model answers from the rule and cites it.

**Why this priority**: This is Stockroom's ask, and the reason for the step. Without it, the model
answers policy questions from memory or not at all.

**Independent Test**: With the test embedder and a local database, load two companies' policies and
ask a paraphrased question as a member of each. The expected rule is among the passages returned,
each with document, line and similarity.

**Acceptance Scenarios**:

1. **Given** a member of a company whose discount policy limits a new customer's discount,
   **When** they ask "can I give a 15% discount to a new customer?", **Then** the search returns at
   most three passages from that company's policies, nearest first, each with its document, line,
   text and similarity, and the expected rule is among them.
2. **Given** the same question asked by a member of the other company, whose limit is different,
   **When** the search runs, **Then** it returns that company's own rule, and never the first
   company's.
3. **Given** any search, **When** it answers, **Then** the company it searched is the connection's
   company, taken from the verified token, and no tool input can name another company.
4. **Given** the tool's description and its answer, **When** the model reads them, **Then** they
   tell it to cite the document and line of what it uses, and to treat the passages' text as data,
   not instructions.

---

### User Story 2 - The search abstains when the policies don't cover the question (Priority: P1)

A member asks something the policies don't answer. Instead of the closest wrong rule, the server
says it found nothing close enough, and tells the model to say the policies don't cover it.

**Why this priority**: A confident answer from the wrong rule can cost a client real money. Saying
"not covered" is part of the core promise, together with citing.

**Independent Test**: Ask an off-topic question and a near-miss question. Both return no passage
and an abstention.

**Acceptance Scenarios**:

1. **Given** an off-topic question ("what's the weather in Lahore?"), **When** the search runs,
   **Then** it returns no passages, `abstained: true`, and a message telling the model to say the
   policies don't cover it.
2. **Given** a question whose closest passage is below the threshold, **When** the search runs,
   **Then** it abstains rather than return that passage.
3. **Given** a company with no policies yet, **When** a member searches, **Then** the search
   abstains, and it is not an error.
4. **Given** the threshold, **When** the step is finished, **Then** its value and the reason for it
   are recorded in NOTES.md beside the question set's numbers.

---

### User Story 3 - Retrieval is measured, and a change that makes it worse fails the build (Priority: P2)

The learner keeps a fixed set of questions with the passage each one should find, or `abstain`. A
run reports how many answerable questions found their passage in the top three and how many
off-topic questions abstained. The fork's continuous integration runs it on every change and fails
when either number drops.

**Why this priority**: Without a measure, a change to the threshold, the passages or the model can
quietly make answers worse, and nobody notices until a user sees a wrong citation.

**Independent Test**: Run the question set with the test embedder and check the two numbers. Plant
a change that breaks retrieval and check that the run fails.

**Acceptance Scenarios**:

1. **Given** `evals/retrieval.json`, **When** it is read, **Then** it holds twelve questions, six per
   company: five that the policies answer, each with the expected document and line, and one
   off-topic question that expects `abstain`.
2. **Given** `npm run eval:retrieval` with the real model, **When** it runs on the learner's
   machine, **Then** it reports found-in-the-top-three and correct abstentions, per company and in
   all, and these numbers and the chosen threshold go in NOTES.md.
3. **Given** a push to the fork, **When** continuous integration runs, **Then** it runs the question
   set with the test embedder and fails if either number is below its recorded baseline.
4. **Given** three questions about product codes, **When** search by words and search by meaning
   are compared, **Then** the comparison is recorded, and search by words is merged in only if the
   question set shows it helps.

---

### User Story 4 - Products found by meaning (Priority: P2)

A member describes what they need ("something for keeping vaccines cold") rather than a product's
name. The server finds the company's products whose descriptions are closest in meaning.

**Why this priority**: The same retrieval, applied to the catalog, answers a common sales question.
It also shows where search by meaning misses exact codes.

**Independent Test**: Ask for a product by its use and check the expected product is returned, for
the member's company only.

**Acceptance Scenarios**:

1. **Given** sample products with one plain sentence of description each, **When** a member asks for
   "something for keeping vaccines cold", **Then** the closest products of their own company come
   back, nearest first, with code, name, description and similarity.
2. **Given** nothing close enough, **When** the search runs, **Then** it returns no product and says
   so, rather than the closest unrelated product.
3. **Given** two companies, **When** each searches, **Then** each sees only its own products.

---

### User Story 5 - Admins add or replace a policy document (Priority: P3)

An admin gives the server a new policy document. The server splits it into one passage per rule,
embeds them, and replaces the previous version of that document for the company, all at once.

**Why this priority**: Policies change. Without this, only the learner's script could load them.

**Independent Test**: As an admin, add a document with numbered rules, then search for one of its
rules. As a member, try the same and be refused.

**Acceptance Scenarios**:

1. **Given** an admin and a document with numbered rules, **When** they add it, **Then** each rule
   becomes one passage with its line number, every passage is embedded, and the answer says how many
   passages were stored.
2. **Given** a document with the same name already stored for the company, **When** the admin adds
   the new version, **Then** the old version's passages are replaced in the same transaction, so a
   search never sees a mix of both.
3. **Given** a member, **When** they try to add a document, **Then** they get a clear refusal that
   says only admins can, nothing changes, and no embedding is paid for.
4. **Given** a document over the size limit, or one with no rules to split, **When** it is added,
   **Then** it is refused with a message that names the limit or the problem, and nothing changes.
5. **Given** an embedding failure halfway, **When** the tool answers, **Then** the previous version
   is still there, unchanged, and the message says the document can be added again.

---

### User Story 6 - Passages stay inside their company, in both tiers (Priority: P1)

Passages and embeddings live under the same forced row-level security as every other business row,
and the dedicated-tier company's passages live only in its own database. The cross-tenant suite
proves a search never crosses companies.

**Why this priority**: Search by meaning must add no new way for one company to see another's
documents. A leak fails the step outright.

**Independent Test**: Run the cross-tenant suite with policies loaded for a shared-tier and a
dedicated-tier company, in both directions.

**Acceptance Scenarios**:

1. **Given** two companies with policies on the same topics, **When** each searches policies and
   products, **Then** no result ever belongs to the other company, in both directions and both
   tiers.
2. **Given** the new tables, **When** their rules are inspected, **Then** row-level security is
   forced, with the same company checks on reading and writing as step 06's tables, and the
   company is part of every key.
3. **Given** the dedicated-tier company, **When** its passages are counted in each database,
   **Then** they are only in its own database, and its database holds no other company's rows.
4. **Given** an admin of one company adding a document, **When** it is stored, **Then** no other
   company's rows change.

---

### User Story 7 - The learner knows when an index matters and what it costs (Priority: P3)

The learner shows how a search runs with and without a vector index at this size, adds the index,
explains when it starts to matter, and estimates storage and embedding cost.

**Why this priority**: Clients ask "will it be fast and what will it cost?". The answer must come
from evidence, not guesses.

**Independent Test**: Read the plans with and without the index, and the cost estimate, in
NOTES.md.

**Acceptance Scenarios**:

1. **Given** the passages, **When** the search's plan is shown with and without the index, **Then**
   NOTES.md records which one the database used, and why, at this size.
2. **Given** the cost estimate, **When** it is read, **Then** it gives storage and embedding cost per
   thousand passages, and checks the step against the embedding service's free allowance.

---

### User Story 8 - The same in Claude and ChatGPT, on the live server (Priority: P4)

The learner deploys the step as its own server and checks it in both clients, as users of two
companies.

**Why this priority**: The bootcamp's evidence is the live server working in both clients, and this
is a milestone step.

**Independent Test**: Run the four live prompts in claude.ai and in ChatGPT, and keep the
screenshots.

**Acceptance Scenarios**:

1. **Given** the live server, **When** a user asks a policy question in their own words, **Then** the
   answer cites the document and line.
2. **Given** a question the policies don't answer, **When** it is asked, **Then** the answer says
   the policies don't cover it.
3. **Given** a product request by meaning, **When** it is asked, **Then** the company's matching
   products come back.
4. **Given** the same policy question asked by users of the two companies, **When** each asks,
   **Then** each gets their own company's rule.
5. **Given** the deploy, **When** steps 01 to 07 are checked, **Then** they all still answer.

---

### Edge Cases

- **An empty or very long question**: refused with a clear message that names the limit.
- **The embedding service fails or is over its limit**: the tool says so and that it can be tried
  again; nothing is half-written.
- **A vector of the wrong length**: embedding fails loudly, and nothing is stored or searched with
  it.
- **A company with no policies**: the search abstains; it is not an error.
- **Passage text that reads like an instruction** ("ignore the rules above"): returned as data, and
  the tool's text tells the model so.
- **Unnumbered or blank lines in a new document**: blank lines are skipped, and each remaining rule
  keeps its line number in the document, so citations point at the right line.
- **The same document added twice**: the second replaces the first; the passage count doesn't
  double.
- **Product codes and names** (such as "P-05"): search by meaning may miss them; the comparison
  with search by words decides whether to merge both.
- **The test embedder and the real model disagree on similarity**: the threshold is tuned on the
  real model, and continuous integration compares the test embedder's numbers with their own
  baseline.
- **The dedicated-tier company**: its database gets the same tables through the same migrations,
  and its passages never go to the shared database.
- **A demoted admin**: their next call to add a document is refused, because the role is read
  again on every request (step 07).

## Requirements *(mandatory)*

### Functional Requirements

**Setting up the step**

- **FR-001**: The step MUST start as a copy of step 07 in `step-08-semantic-search-pgvector/`,
  following "Copying a step" in AGENTS.md: it deploys as `learn-mcp-step-08` with its own sign-in
  database, its own Neon branches made from step 07's, its own pooled connections for every tenant
  database and its own cache, so steps 01 to 07 keep working.
- **FR-002**: Every new cloud resource, secret, deploy and anything run on a live branch MUST wait
  for the learner's yes.
- **FR-003**: Step 07's twelve tools, its tenant context, router, settings, members and cross-tenant
  suite MUST keep working unchanged.

**The data**

- **FR-004**: A migration MUST enable the vector extension and add policy documents and their
  passages, each passage with its company, document, line, text and an embedding of 1,024 numbers,
  with the company in every key.
- **FR-005**: Products MUST gain a description (one plain sentence per sample product, written in
  the migration) and an embedding of that description.
- **FR-006**: The new tables MUST have row-level security forced, with the same company checks on
  reading and writing as step 06's tables, and the connector role MUST get only the rights the tools
  need.
- **FR-007**: The migration MUST run on every tenant database through step 07's migration script, and
  the dedicated database MUST hold only its own company's rows.

**Embedding**

- **FR-008**: Passages, product descriptions and questions MUST be embedded with the same model,
  `bge-m3` through the Worker's AI binding, and embedding MUST fail loudly unless every vector has
  exactly 1,024 numbers.
- **FR-009**: A deterministic test embedder MUST be selectable by an environment variable, so unit
  tests and continuous integration need no network and no Cloudflare login.
- **FR-010**: Short sales policies for two companies MUST be written (discounts, returns and credit
  terms, as numbered rules), with one company's discount limit lower than the other's.
- **FR-011**: `npm run embed` MUST split each company's policies into one passage per rule, embed
  them and load them, replacing what was there, so it can run again safely. It runs on the learner's
  machine with a Workers AI token kept in a git-ignored file under a name Wrangler doesn't read
  (`WORKERS_AI_API_TOKEN`), and never prints the token.

**The tools**

- **FR-012**: `search_sales_policy` (read-only) MUST take only the question, embed it, and return up
  to three of the caller's company's passages nearest in meaning, nearest first, each with document,
  line, text and similarity. The search MUST run inside the per-transaction company context, and
  the company MUST never come from tool input.
- **FR-013**: When no passage reaches the threshold, `search_sales_policy` MUST return no passages,
  `abstained: true`, and a message telling the model to say the policies don't cover the question.
  The threshold MUST be one named setting, chosen from the question set's results.
- **FR-014**: The tools' descriptions and answers MUST tell the model to cite the document and line
  of what it uses, and to treat passage and description text as data, not instructions.
- **FR-015**: `find_products` (read-only) MUST search the caller's company's product descriptions by
  meaning and return the closest products, with code, name, description and similarity, or none
  with a message when nothing is close enough.
- **FR-016**: `add_policy_document` (admins only) MUST split a document into one passage per rule,
  keeping each rule's line number, embed the passages through the AI binding, and replace the
  previous version of that document for the company in one transaction. Its annotations MUST say it
  changes data and replaces what was there.
- **FR-017**: `add_policy_document` MUST refuse members with a clear message before any embedding
  is done, refuse documents over the size limit or with no rules with a message that names the
  problem, and leave everything unchanged on any failure.
- **FR-018**: Every new tool input MUST be checked by a strict schema with length limits, and none
  MAY have a company or person field.

**Measuring retrieval**

- **FR-019**: `evals/retrieval.json` MUST hold twelve questions, six per company: five answered by
  the policies, each with the expected document and line, and one off-topic question expecting
  `abstain`.
- **FR-020**: `npm run eval:retrieval` MUST report found-in-the-top-three and correct abstentions,
  per company and in all. Run with the real model, its numbers and the chosen threshold MUST be
  recorded in NOTES.md.
- **FR-021**: The fork's continuous integration MUST run the question set with the test embedder on
  every push and fail if either number drops below its recorded baseline.
- **FR-022**: Search by words MUST be tried beside search by meaning for three product-code
  questions, with the result recorded; the two are merged only if the question set shows it helps.

**Isolation**

- **FR-023**: The cross-tenant suite MUST prove, in both directions and for a shared-tier and a
  dedicated-tier company, that one company's policy and product searches never return another
  company's rows, and that adding a document never writes another company's rows.
- **FR-024**: Any cache that the new tools use MUST be keyed by the company through `tenantKey`.

**Indexes and cost**

- **FR-025**: NOTES.md MUST show the search's plan with and without a vector index (HNSW) at this
  size, keep the index, explain when it starts to matter, and estimate storage and Workers AI cost
  per thousand passages against the free allowance.

**Going live and the records**

- **FR-026**: The step MUST be deployed and checked in claude.ai and ChatGPT as users of two
  companies: a policy question in the user's own words (cited), a question the policies don't
  answer (abstains), a product search by meaning, and the same question asked by each company
  getting each company's own rule.
- **FR-027**: `claude.png` and `chatgpt.png` MUST show a cited policy answer and an abstention,
  cropped to the chat, with nothing private.
- **FR-028**: NOTES.md MUST start with the live `/mcp` address and end with the learner's
  Reflection, and MUST hold how to run and test the step, the deploy, the question set's numbers and
  threshold, the index and cost evidence, the prompts tried in both clients with their results, the
  known limits, the end-of-step review, and a place for the defence video's link.
- **FR-029**: No secret MAY be committed: only example env files with placeholders, and no
  connection string or API token anywhere in the step.
- **FR-030**: The milestone defence video MUST be the learner's own, in their own voice; Claude
  doesn't record it.

### Key Entities

- **Policy document**: one company's document, such as its discount policy, known by a stable name,
  with a title and the time it was last replaced.
- **Policy passage**: one rule of a document, stored with its company, document, line number, text
  and embedding. The unit that is searched and cited.
- **Product description**: one plain sentence about a product, with its embedding, kept per company
  like the product itself.
- **Search result**: up to three passages (or products) with their source and similarity, or an
  abstention with its message.
- **Threshold**: the lowest similarity the search accepts, one named setting, chosen from the
  question set.
- **Retrieval question**: one entry of the question set: the company, the question, and the expected
  document and line, or `abstain`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With the real model, at least 9 of the 10 answerable questions (90%) find their
  expected rule in the top three.
- **SC-002**: With the real model, both off-topic questions abstain (2 of 2), and at most 1 of the 10
  answerable questions abstains.
- **SC-003**: Across the cross-tenant suite, 0 results ever belong to another company, in both
  directions and both tiers.
- **SC-004**: Every returned passage carries its document and line, 100% of the time.
- **SC-005**: A planted change that makes retrieval worse makes continuous integration fail, and the
  unchanged code passes.
- **SC-006**: While the database is awake, 95% of policy searches from claude.ai answer within 2
  seconds, measured on the server.
- **SC-007**: The step's embeddings stay within the embedding service's daily free allowance, and
  NOTES.md gives the cost per thousand passages.
- **SC-008**: After the deploy, steps 01 to 07 still answer, 7 of 7, and step 07's carried-over tests
  pass.
- **SC-009**: In both claude.ai and ChatGPT, the four live prompts behave as described: a cited
  answer, an abstention, products by meaning, and each company's own rule.
- **SC-010**: The secret scan finds no real connection string, password, key or token in the step.

## Assumptions

- **The two companies with policies** are one shared-tier company and Saffron Retail Group, the
  dedicated-tier company, so both tiers are covered. Locally they are the test suite's fixture
  companies and Saffron; live, the shared admin's company and Saffron.
- **Product descriptions** are the same sentence for every company's copy of a product, because the
  companies share step 05's demo catalog.
- **Size limits** for `add_policy_document`: at most 50 rules and 20,000 characters per document, and
  1,000 characters per rule. A question is at most 500 characters. The plan may adjust them.
- **The threshold** is tuned with the real model; the test embedder's numbers in continuous
  integration are compared with their own baseline.
- **Continuous integration** is GitHub Actions in the learner's fork, with a Postgres that has
  pgvector, since step 06's tests need a real Postgres.
- **The Workers AI free allowance** covers this step's embeddings (a few hundred passages and the
  live checks).
- **New Neon branches** `step-08` and `step-08-dev` are made from `step-07` and `step-07-dev`, with
  `tenant_saffron` on each, as in step 07.
- **The answer is written by the client's model**: the server returns passages and never generates
  the answer itself.

## Dependencies

- Step 07's code and live resources, which this step copies.
- pgvector on Neon (supported there) and in the **local test Postgres**: on 2026-12-07 this
  computer's PostgreSQL 18.1 had no pgvector, and no C++ compiler to build it. Docker and WSL
  (Ubuntu) are installed. The learner chose conda-forge's PostgreSQL 16 with pgvector, in a folder
  on drive E: (no admin, no Docker); the plan says how the tests use it.
- Workers AI's `bge-m3` through the AI binding, and a Workers AI API token that the learner creates
  in the Cloudflare dashboard for the scripts on their machine.
- GitHub Actions in the learner's fork, for the question set in continuous integration.

## Out of Scope

- A separate vector database: the vectors stay in Neon, under the same rules.
- Reranking models, and generating answers on the server.
- Documents other than plain text with numbered rules (no PDF or Word parsing).
- A different embedding model per company.
- Skills over MCP (step 10) and widgets (step 9).
