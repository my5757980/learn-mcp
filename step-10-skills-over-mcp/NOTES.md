# Step 10 notes: Skills over MCP

**Live MCP server:** https://learn-mcp-step-10.yaseen-fde.workers.dev/mcp

This is Stockroom's server from step 09 with two skills, served through the Skills over MCP
extension (`io.modelcontextprotocol/skills`):

- **`monthly-sales-review`**, one shared skill for every company. It tells the model how to turn
  `get_sales_summary` and `list_orders` into one short monthly review: the chart, the table, a short
  narrative and two or three recommendations. It holds no company's data.
- **`company-playbook`**, built on every request for the caller's own company, from that company's
  database: its monthly revenue and order targets, product terms and sign-off steps. Each value is
  shown as quoted data under its own heading, never as an instruction.

A new admin-only tool, `update_company_playbook`, saves those four parts. Both skills sit at the
same addresses for every company (`skill://stockroom/<skill>/SKILL.md`), so no address names a
company, and every skills answer is cached `private`. The design is in
`specs/step-10-skills-over-mcp/` (spec, plan, research, data model, contracts and tasks).

## What the SDK does for us, and what we decide (README prompt 4)

MCP SDK v2 (2.4.0) ships the extension as `@modelcontextprotocol/server/ext/skills`, so this step
writes no `skills/list` or `skills/get` handler of its own.

- **The SDK** answers `skills/list` and `skills/get`, serves each file through `resources/read` under
  the template `skill://stockroom/{+path}`, and builds each entry with `skillEntry`: the name and
  description from the frontmatter, and each file's address, size and SHA-256 digest. It checks every
  entry before sending it, and it refuses any address that isn't exactly one it was given.
- **We decide** which skills each caller gets, and how long a client may keep them:
  - `createServer` builds a new skill source for every request, from that request's verified
    company, so the playbook is always the caller's own. No tool, skill or address takes a company
    ID.
  - Every answer carries `cacheHint: { ttlMs: 0, cacheScope: "private" }`, so no shared cache keeps
    one company's answer for another.
  - The extension has no version field. The playbook's digest is the SHA-256 of its bytes, and the
    bytes hold the date of the last change, never the time of the request, so the digest changes
    exactly when the playbook does.
  - When a company's database is down, `skills/list` still lists the shared skill, and the playbook
    answers -32603 with a plain message and no connection detail.

## Tools and skills (README prompt 6)

No tool description changed, because none held a procedure that spans several tools. The monthly
review's order of calls, months and write-up was never in step 09's descriptions; it is new in the
skill. What the descriptions hold stays there, because a client without skills reads only them:

- what each tool does, its limits and units: `get_sales_summary`'s months and `limit`,
  `list_orders`' filters and pages, `create_order`'s 1 to 20 lines;
- when to confirm first: `create_order`, `remove_member`, `update_company_settings` and
  `update_company_playbook`;
- which of two tools fits one request (`get_sales_summary` or `list_orders`, `create_order` or
  `open_order_form`). Each is a choice for one call, not a procedure;
- `describe_schema`'s hint to check which months have data before answering about "last month". It
  says when to use that tool; the skill says what "last month" means;
- `update_company_playbook`'s "load the company-playbook skill first", which keeps a list from
  losing entries by mistake.

The contract test pins every description, so it proves nothing moved by accident. The skill's
version stays "1.0.0".

## Company text stays data

`update_company_playbook` takes each list entry as one line of plain text, up to 200 characters, and
refuses control characters, line and paragraph separators, every bidirectional control (such as
U+202E or U+200F) and the invisible tag characters (U+E0000 to U+E007F). Everything else is kept as
typed and shown quoted. The hostile samples in the tests (instructions to the model, quotes,
backslashes, `#` and `---`, backticks, `</skill>`, a Markdown link, HTML, emoji, and Urdu with a
zero-width non-joiner) all stay quoted data under their own heading, through the tool, the database
and the skill. The rules refused none of them.

## Going live

After the learner's yes to step 10's whole live setup, on 2026-12-08:

- **Neon**: the branch `step-10`, made from `step-09`, with `neondb` and `tenant_saffron` both at 15
  migrations (0015 adds the two playbook tables under forced row-level security). The free plan's
  10 branches were all in use, so at the learner's request Claude deleted `step-06-dev`, a
  development branch with no child that no live step uses.
- **Cloudflare**: the D1 database `learn-mcp-step-10-auth` with its two sign-in migrations, the KV
  namespace `learn-mcp-step-10-cache`, two Hyperdrive configurations with query caching off
  (`learn-mcp-step-10` for the shared branch, `learn-mcp-step-10-saffron` for Saffron's database), a
  new password for `stockroom_app`, and a new `BETTER_AUTH_SECRET`. Their IDs are in
  `wrangler.jsonc`; none is step 09's.
- **The deploy**: version `ad7b55aa-8f8b-4f90-82c6-5787df618467`, 5,550.27 KiB (1,143.23 KiB
  gzipped), starting in 263 ms. Without a token `/mcp` answers 401, and steps 07 to 09 still answer.
- **Four made-up people**: an admin and a member of a shared-tier company (200 demo orders, in PKR)
  and of Saffron Retail Group (its own database, 202 orders, in AED). Both companies' orders come
  from the same made-up demo data, so their monthly totals match; the currency and the playbooks
  differ. Each admin set a different playbook through `update_company_playbook`.
- **The scripted check**, with the SDK's `SkillsClient`, as each of the four people: both skills
  listed, got and read; every digest verified; every answer `ttlMs: 0` and `private`; the shared
  skill byte for byte the same as this computer's `SKILL.md`; ten spellings of other addresses each
  refused by `skills/get` with -32602, and none of them returned the other company's playbook through
  `resources/read`; a member refused by `update_company_playbook`, with the digest unchanged. All
  checks passed for all four. The MCP Inspector wasn't used: the script reads both files through the
  same template, and claude.ai read both live (below).

### In claude.ai and ChatGPT

- **claude.ai**: the custom connector "Stockroom step 10", signed in first as the shared company's
  admin, then as Saffron's member. The other Stockroom connectors were off during the checks and
  were turned back on after them. Model Haiku 5.5, permission mode Auto.
- **ChatGPT**: a custom MCP server created as a plugin, signed in first as Saffron's admin, then,
  after an uninstall and install, as the shared company's member. Default plugin permissions; every
  approval was answered "Allow once".
- **Proof**: `npx wrangler tail learn-mcp-step-10 --format json` logged every call, all 200 apart
  from each client's first call without a token (401). claude.ai made 2 `skills/list`, 9
  `skills/get`, 7 skill file reads and 11 tool calls. ChatGPT made 7 tool calls and no skills call
  at all.
- **The test browser's sign-in**: as in step 09, this computer's network resets Chrome's encrypted
  hello to `workers.dev`, so a small forwarder on 127.0.0.1, outside the repo, passed the sign-in
  pages' requests to the server, and the made-up passwords went from a local file into the form
  without being printed. The chats themselves need no such help: the clients reach the server from
  their own clouds.

| # | Prompt | claude.ai | ChatGPT |
| --- | --- | --- | --- |
| Set | "Set our playbook: …" (each admin, different values) | Shared admin: "loaded the company-playbook skill", found all four values already saved and changed nothing, then asked whether to drop a second product term the request didn't mention | Saffron admin: no skill, so it warned that both lists would be replaced and asked first; then asked for approval (below) and saved AED 1,200,000, 30 orders, one term, one sign-off step |
| 7 | "Add a sign-off step: the owner approves refunds." (admin) | Saved with no approval asked (Auto), keeping the regional manager's step first | Asked for approval again, then saved, keeping the earlier step (it knew the list from the same chat) |
| 5 | "Who has to approve a large order here?" | Shared admin, new chat: "Loaded 2 skills", the regional manager over 500,000, and "the owner approves refunds, not orders": the next read showed the change | not asked |
| 1 | "Prepare our monthly sales review for November 2026." | Shared admin: the review skill, then the playbook skill, then four tools at once (two summaries, settings, orders), the chart and the table, a narrative against the targets and three recommendations | Saffron admin: no skill; three `get_sales_summary` calls and the chart, a long report with five recommendations, the targets taken from its memory of the earlier chat |
| 2 | "How did last month go compared with the month before?" | Saffron member: "Loaded the monthly-sales-review and company-playbook skills", then the chart, the table and a review against Saffron's own targets | not asked |
| 4 | "What is our monthly revenue target?" | Saffron member: AED 900,000 from the playbook, and order target 25 | Saffron admin: 1,200,000 with no call to the server (from its memory of the earlier chat). Shared member: "PKR 1,200,000", which is Saffron's value (see Tenant isolation) |
| 6 | "Change our order target to 50." (member) | Refused by the server: only an admin can change the playbook; "It's still 25" | Asked for approval, then refused by the server: "Member permissions, not Admin" |

## Client support

Checked on 2026-12-08.

- **From the README and the matrix**: the README says Anthropic announced public beta support in
  Claude and Claude Code on 2026-11-24, on by default for Pro, Max and Ultra plans. The
  [client support matrix](https://modelcontextprotocol.io/extensions/client-matrix) lists ChatGPT's
  support as partial, linking OpenAI's page on importing skills from an MCP server, and had no
  Skills entry for Claude when it was read for the plan.
- **claude.ai, as seen**: supported. It called `skills/list` as soon as the connector was added,
  listed both skills in the chat's plugin menu ("company-playbook · Stockroom step 10" and
  "monthly-sales-review · Stockroom step 10"), and loaded them in the chats on its own. Each chat
  shows a "Loaded … skill" line, and the server log shows the matching `skills/get` and
  `resources/read` of each `SKILL.md`. It asked for no approval to load a skill, before or after
  the playbook's digest changed (permission mode Auto).
- **ChatGPT, as seen**: no skills for this account. Its Skills page says "Skills aren't available
  for this account", and in the log it never called `skills/list`, `skills/get` or a skill read, so
  it copied no skills when the plugin was added, and a playbook change can't reach it through skills.
  Every tool still works there: the playbook was saved and refused through the tool, and the review
  came from the sales tools.
- **Claude Desktop** wasn't tried; it uses the same account's connectors as claude.ai.

The screenshots: `claude.png` shows both skills loaded for the review, with the chart;
`claude-playbook.png` shows the playbook skill loaded and the playbook changed; `chatgpt.png` shows
ChatGPT's own note that skills aren't available for this account. All three are cropped to the
chat or the note.

## Claude and ChatGPT compared

- **Skills**: claude.ai found and used both skills with no prompting; ChatGPT had none, so it worked
  from the tool descriptions alone. That is why the descriptions keep every per-call rule.
- **Editing a list**: claude.ai read the current playbook before changing it and kept the existing
  entries. ChatGPT couldn't read it, so it warned that the lists would be replaced and asked first;
  in a later message of the same chat it kept the earlier step because it remembered it.
- **The review**: with the skill, claude.ai's review followed it (the month and the month before,
  the chart and the table, two or three recommendations, the playbook's targets). Without it,
  ChatGPT wrote a longer report with five recommendations.
- **Approvals**: claude.ai ran every tool without asking (permission mode Auto). ChatGPT asked
  "Allow ChatGPT to use Stockroom step 10?" before each `update_company_playbook` call, each time
  with its own summary of the change and, the first time, "Sharing data includes: financial facts".
  It asked again for the second change and for the member's attempt, and never for the read-only
  tools.
- **Where calls ran**: claude.ai's through IAD (Ashburn), ChatGPT's through SYD (Sydney); the tool
  calls took about 0.8 seconds from claude.ai and 3 to 4 seconds from ChatGPT.

## Tenant isolation

- **On the server**, it held everywhere. Each person got only their own company's playbook through
  the same address: the shared admin saw PKR 2,500,000, 40 orders, "Net 30 for distributors" and the
  regional manager's step; Saffron's member saw AED 900,000, 25 orders, cash on delivery and the two
  managers' step. The shared member's only ChatGPT call, `get_company_settings`, answered with the
  shared company's settings, which is where the PKR in ChatGPT's answer came from. The cross-tenant
  suite proves no company can list, get or read another's playbook by any address, in either tier.
- **In ChatGPT's memory**, it didn't. One ChatGPT account was used for both companies' made-up
  people. After Saffron's admin saved a revenue target of 1,200,000, the shared company's member
  asked for "our" target, and ChatGPT answered "PKR 1,200,000": Saffron's number with the shared
  company's currency. The log shows the only call was `get_company_settings`, which holds no
  playbook. The server never sent Saffron's playbook to the shared member; ChatGPT's own memory of
  the earlier chat did. ChatGPT's plugin page warns that it "may share relevant chats and memories"
  with the app. For real use, each person has their own ChatGPT account; a person who belongs to two
  companies should turn memory off, or keep each company's work in a separate account. For testing,
  use a separate ChatGPT account for each company.

## Mistakes and how they were fixed

- **Two invisible characters went into a test file as raw characters**: the file tool saved two
  escape sequences as the characters themselves, which broke the file. They are escapes again, the
  hard-to-see characters in tests are now built from code points, and a scan checks new files.
- **Three more places list every company table**, and tasks.md named none of them: the connector
  role's test, the test database's setup, and `describe_schema`'s row counts. The new tables were
  added to all three when their tests failed.
- **Two step 09 tests said the server has no resource templates.** The extension adds one,
  `skill://stockroom/{+path}`, which names no company, so both tests now expect exactly it.
- **Neon's 10-branch limit** stopped the branch for this step. With the learner's go-ahead, Claude
  deleted `step-06-dev` after checking that it had no child branch.
- **Low memory** stopped the first full test run. The suite then ran in parts, one at a time, in the
  foreground, after the learner cleared space on the C: drive.
- **The first question about the live setup** named the resources and wasn't understood. Asked again
  by what it does ("put step 10 on the internet, with new free things in your Cloudflare and Neon
  accounts"), it got a yes.

## Review rounds

- **Round 1 (a second Claude agent, review only, 2026-12-08).** No cross-tenant leak was found. Fixed,
  each with a failing test first:
  - the save's answer gave a replaced list's old entries as a count only; it now quotes every old
    and new entry, so a mistake can be undone;
  - two first saves at once could mix, because a row lock locks nothing before the first save; an
    advisory lock per company now makes saves wait for each other;
  - a playbook read ran its queries at READ COMMITTED, so a save could land between them; every read
    transaction now runs at REPEATABLE READ and sees one moment;
  - three bidirectional controls (U+061C, U+200E and U+200F) and the tag characters passed the item
    rules; they are refused now.

  Recorded without a change: the SDK checks the input before the role, so a member's bad input gets
  the input's refusal (nothing is saved either way); FR-005's "by product and by customer" became a
  spec amendment; at the tool's limits a playbook reaches about 15 KB, and a test keeps it under
  16 KB; and `resources/read` folds a `..` path into the caller's own address. After the fixes, 60
  Workers test files (880 tests), 11 screen test files (121 tests) and the type check passed.
- **Round 2 (Codex CLI with gpt-6-luna at high reasoning effort, review only, 2026-12-08).** The first
  run couldn't read the files, because Codex's sandbox doesn't start on this computer, and reported
  nothing. The second ran from an empty folder with every tool turned off, reading the 31 files it
  needed as text: the skills, the playbook code and tool, migration 0015, the build step, the tests,
  the contracts and these notes. It found no cross-tenant leak and nothing wrong with the quoting,
  the digest, the lock, the row-level security or the build step. Its one finding (low): the entries
  table checks each position's range and that it is unique, but not that positions have no gaps,
  which data-model.md promised. The save is the only writer and always rewrites a whole list at 1 to
  n, and the skill numbers entries itself, so a gap couldn't show. data-model.md now says which part
  keeps them gap-free, and a new test stores a shorter list and finds positions 1 to n with nothing
  left over. Migration 0015 is unchanged, because it already runs in both live databases. That test
  file (34 tests) and the type check passed. No server code changed after the deploy, so the server
  wasn't deployed again.

## How to run and test

From `step-10-skills-over-mcp/`:

- `npm install`, then copy `.dev.vars.example` to `.dev.vars` with a new `BETTER_AUTH_SECRET`.
- `npm run build:skills` turns `src/skills/` into `src/skills/shared-skills.generated.ts`. `dev`,
  `test`, `typecheck` and `deploy` run it first, with `build:widgets`.
- The tests need PostgreSQL with pgvector: name its `bin` folder in `.env.test` as `PG_BIN`. Then
  `npm run typecheck` and `npm test` (the Workers suite, then the screens' suite in Node). On a small
  computer run one file at a time with `npx vitest run <file>`, never two runs at once: they share
  the test database.
- `npm run dev` serves the Worker on http://localhost:8787 for the MCP Inspector at `/mcp`, where the
  template `skill://stockroom/{+path}` appears under resource templates. It needs a development
  branch: `.env.example` names `step-10-dev`, which this fork doesn't have, so make it from `step-10`
  first (only with the learner's yes) or point the local strings at another database.
- The `:live` scripts are step 09's, pointed at the `step-10` branch through `.env.live`.
- `npm run deploy` publishes `learn-mcp-step-10`, only with the learner's yes.

## Known limits

- **Editing a list needs the current list.** Without skills, the model can't read the playbook, so
  it has to ask the person or replace the whole list. The tool's answer quotes the old and new
  entries, so a mistake can be undone.
- **ChatGPT's memory spans companies** (Tenant isolation, above). The server can't see or clear it.
- **An admin's change between a client's list and its read** fails the client's digest check once;
  the client then fetches again.
- **The extension is a beta**, and what each client shows and asks may change. This was checked on
  2026-12-08.
- **No history of past playbooks.** Only the latest playbook is kept, with who changed it and when.
- **Cache fields need the 2026-07-28 protocol.** A client on an older protocol version gets no
  `ttlMs` or `cacheScope`, so whether it caches a skill is up to the client.
- **One address for every company.** A person connected to two companies in one client relies on the
  client keeping each connection's skills apart.
- **Size**: the shared skill is about 3 KB, and a typical playbook under 1 KB (917 and 909 bytes
  live). At the tool's limits a playbook reaches about 15 KB.
- **Step 09's limits carry over**, such as the order form not being tied to the company it opened
  for.

## Credits

- **Neon and Cloudflare**: Claude made the `step-10` branch with Neon's command-line tool, and the D1
  database, KV namespace and both Hyperdrive configurations, set the secret and deployed the Worker,
  after the learner's yes. Claude deleted `step-06-dev` at the learner's request.
- **The code, the tests and these notes**: written by Claude in Claude Code, from the spec, plan and
  tasks in `specs/step-10-skills-over-mcp/`, which the learner approved.
- **The skills** use the MCP SDK's own Skills over MCP extension, `@modelcontextprotocol/server`
  2.4.0.
- **The data** is step 05's made-up demo data and step 08's policies. Every name in it is made up,
  and so are the test accounts and the playbooks.

## Project defence

Step 10 ends a milestone, so the learner records a defence of up to five minutes (SUBMITTING.md,
section 10): it works, one tool end to end, one tenant-isolation decision, one change they made.

- Video link: (the learner adds it here)

## Submission checklist

- [x] Fork synced with the bootcamp repo: on 2026-12-08 the bootcamp's 16 new commits were merged,
  so `main` has every commit of the bootcamp's `main` (none behind)
- [x] All code in `step-10-skills-over-mcp/` and pushed: done on 2026-12-08 by Claude, at the
  learner's request. The step, its spec, its prompt records and its CI workflow went in one commit,
  pushed to the fork only
- [x] No secrets committed (`.dev.vars.example` only): the 244 files to commit were scanned at the
  hand-off on 2026-12-08, with no connection string, password, token, account ID, email address,
  empty file or stray hidden character found (the one U+2028 is step 09's test data, on purpose);
  `.dev.vars`, `.env.live` and `.env.test` are git-ignored
- [x] Deployed to the learner's own Cloudflare account, and `/mcp` works
- [x] Tenant isolation: the shared skill holds no company's data and uses only company-scoped tools;
  each company's playbook is listed and served only to that company, tested through `skills/list`,
  `skills/get` and `resources/read` in the cross-tenant suite and live; every skills answer is cached
  `private`
- [x] Works in claude.ai, with both skills
- [x] Works in ChatGPT, without skills ("Skills aren't available for this account"), recorded above
- [ ] Project defence recorded and its link added here (the learner's)
- [x] `claude.png` (both skills and the chart) and `chatgpt.png` (ChatGPT's skills note) in this
  folder, cropped; `claude-playbook.png` shows the playbook skill and a change
- [x] NOTES.md starts with the live `/mcp` URL
- [x] Reflection: the learner's three picks, below
- [x] Tagged `step-10-done` and pushed: done on 2026-12-08
- [ ] Submitted through the form: later, once, after the last step, before 13 Dec

## Practice questions

Optional and not graded. The learner's own answers to the README's practice questions can go here.

## Reflection

The learner chose each line on 2026-12-08, and Claude wrote it out.

- What I learned: Both skills sit at the same `skill://stockroom/...` addresses for every company,
  yet each company gets only its own playbook, because the server takes the company from the
  verified token, never from the model or the address.
- What was hard and how I got past it: The full test suite kept stopping halfway when the computer
  ran low on memory. I closed another project's dev server and ran the tests in smaller groups, one
  at a time, until every one of them had passed.
- What I will learn next on my own: Durable Objects, to keep each person's own state, such as a
  draft order, which step 11 builds.
