# Quickstart: Step 10 Skills over MCP

Run every command in `step-10-skills-over-mcp/`. Secrets stay in the git-ignored `.dev.vars`,
`.env`, `.env.live` and `.env.test`.

## 1. Set up the copy

1. Copy step 09, following AGENTS.md "Copying a step":
   - rename `step-09` to `step-10`;
   - set `compatibility_date` to the UTC day;
   - give the step its own test port and test cluster (`learn-mcp-step-10-pg`).
2. Run `npm install`, then make `.env.test` with `PG_BIN` as in step 09.
3. Run `npm run typecheck`, then every step 09 test file, one at a time. All must pass before
   anything new is added.

## 2. Build and test

```bash
npm run build:skills       # checks the skill folders, writes the generated module
npm run typecheck
npx vitest run test/skills/company-playbook.test.ts   # then each new or changed file, one at a time
```

New and changed test files:

- `test/skills/shared-skill.test.ts`
- `test/skills/company-playbook.test.ts`
- `test/update-company-playbook.test.ts`
- `test/tenancy/cross-tenant.test.ts`
- `test/capabilities.test.ts`
- `test/row-level-security.test.ts` and `test/data-matrix.test.ts`, through `company-tables.ts`
- the build test, in the Node config

## 3. Look before deploying

Run `npm run dev`, then open the MCP Inspector on `http://localhost:8787/mcp` as a made-up member:

- the resource templates show `skill://stockroom/{+path}`;
- reading `skill://stockroom/monthly-sales-review/SKILL.md` and
  `skill://stockroom/company-playbook/SKILL.md` returns the two files;
- `update_company_playbook` is refused for the member, and works for an admin;
- the playbook file shows the change on the next read.

## 4. Live setup (after the learner's one yes)

Done as for step 09, for step 10:

1. Count the D1 databases (free plan: 10) and the Neon branches (free plan: 10). If either is full,
   stop and show the options in `docs/costs-and-cleanup.md`.
2. Create the D1 database and run its sign-in migrations.
3. Create the KV namespace.
4. Create the Neon branch `step-10` from `step-09`, then run `db:migrate:all:live`, which adds 0015
   on the shared branch and on Saffron's database.
5. Create the two Hyperdrive configurations.
6. Set `BETTER_AUTH_SECRET`, then `npm run deploy`.
7. Sign up the made-up people, then run `db:seed:live`, `db:tenant:saffron:live` and `embed:live`.

## 5. Check in Claude and ChatGPT

Connect `https://learn-mcp-step-10.<subdomain>.workers.dev/mcp`.

- **ChatGPT**: choose Allow once, then @ the plugin in each chat. Switching people means
  Uninstall, then Install.
- **Claude Desktop**: quit it fully after a redeploy.

First, as each company's made-up admin, set a different playbook in the chat:

> Set our playbook: monthly revenue target 2,500,000, monthly order target 40, product term "Net 30
> for distributors", and sign-off step "The regional manager approves any order over 500,000".

Then try these prompts as a member of each company:

| # | Prompt | Expect |
| --- | --- | --- |
| 1 | Prepare our monthly sales review for November 2026. | review skill: chart, table, narrative, 2–3 recommendations |
| 2 | How did last month go compared with the month before? | review skill |
| 3 | Write the month-end sales report for October. | review skill |
| 4 | What is our monthly revenue target? | playbook skill, this company's value only |
| 5 | Who has to approve a large order here? | playbook skill, this company's sign-off steps |
| 6 | As a member: "Change our order target to 50." | refused: only an admin |
| 7 | As the admin: "Add a sign-off step: the owner approves refunds." | saved; the next playbook read shows it |

For each client, record:

- whether each skill was used, and how that was confirmed (the tool calls, the skill shown, or the
  quoted values);
- the approval the client asked for, and whether it asked again after prompt 7;
- that the other company's values never appeared.

Where a client can't load skills, run the scripted check: as each company's member and admin,
list, get and read both skills, verify the digests, and confirm `cacheScope: "private"`. Also read
the two files in the Inspector.

Then write NOTES.md:

- the support status from the matrix and the README, with the date checked;
- the results;
- the tools-and-skills review.

Save `claude.png` and `chatgpt.png`, cropped to the chat, showing a skill in use or the client's
support note.
