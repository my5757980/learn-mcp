https://learn-mcp-step-02.yaseen-fde.workers.dev/mcp

# Step 02 notes: designing good tools

**Done when:** all four notes tools work from the live `/mcp` address in both Claude and ChatGPT,
the model picks the right notes tool for 5 of 5 realistic prompts in each client, notes survive
across separate requests, and no secret is committed.

**Answer: yes.**
- **All four tools work from the live URL in both clients.** See "Tool choice in Claude" and "Tool
  choice in ChatGPT".
- **The right tool for 5 of 5 prompts in each client.** The server's own log proves every call.
- **Notes survive across separate requests.** A note saved in one chat was found in later chats,
  and even by the other client.
- **No secret is in the step.** A search found no tokens or account IDs. The only config file is
  `.dev.vars.example`, and the KV namespace ID in `wrangler.jsonc` is an identifier, not a secret.

Stockroom's account notes for sales reps: `create_note`, `list_notes`, `get_note` and `delete_note`,
stored in Workers KV (binding `NOTES`, namespace `learn-mcp-step-02-notes`). There is no sign-in
until step 4, so use made-up demo notes only.

## Run

```bash
cd step-02-tool-design
npm install
npm run dev            # http://localhost:8787/mcp, with a local KV store in .wrangler/state
```

## Test

```bash
npm run typecheck      # wrangler types && tsc
npm test               # 74 tests in 9 files, in the Workers runtime
```

The test files:
- `persistence.test.ts`: a note saved in one request is read in another, and 20 notes saved at
  once are all kept.
- `create-get.test.ts`, `list.test.ts` and `delete.test.ts`: every tool, its contract messages,
  paging, Urdu text, and note text that tries to give orders.
- `contract.test.ts`: `tools/list` matches the published contract. It checks the names, titles,
  hints, required fields, limits, formats and the opening words of each description.
- `bad-vs-good.test.ts`: the bad schema accepts what the good one rejects.
- `notes-text.test.ts`, `ids.test.ts` and `smoke.test.ts`: the text helpers, the note IDs, and the
  server answering at `/mcp`.

On 2026-12-03 a clean `npm ci`, then the typecheck and all 74 tests, passed.

**A local warning you can ignore:** the Urdu test prints a warning that a `CF-KV-Metadata` header
contains non-ASCII characters. The local runtime passes KV metadata in a header, and it still
stores the text correctly.

Production handles it too. On 2026-12-03 one Urdu note with an emoji went through the live
server: it was saved, listed, read and deleted. The account, the preview and the text all came back
unchanged.

## Deploy

The notes store was created once, with the learner's approval:

```bash
npx wrangler kv namespace create learn-mcp-step-02-notes --binding NOTES --update-config
npm run deploy         # wrangler deploy, only with the learner's approval
```

Deployed on 2026-12-03 as version `a0ef6b7a`. After the deploy, step 01's URL still lists
`greet` and `get_time`.

## Inspector results (local, 2026-12-03)

`npx @modelcontextprotocol/inspector@2.17.0 --cli http://127.0.0.1:8787/mcp`, run against
`npm run dev`. The CLI exits non-zero whenever a tool returns `isError`, which is expected for the
error checks.

| Call | Result |
| --- | --- |
| `tools/list` | exactly `create_note`, `list_notes`, `get_note`, `delete_note` |
| `create_note` Karachi Foods, call, 2026-12-04 | `Saved note note_2woqba8fclq446qr for "Karachi Foods" (call, follow-up 2026-12-04).` |
| `create_note` kind `phone call` | `Input validation error: … kind: kind must be one of: call, meeting, email, visit, other. Example: "call".` |
| `list_notes` account `karachi foods ` | 1 note, matched despite the lowercase and the trailing space, with its preview marked as data |
| `list_notes` limit `0` | `limit must be a whole number from 1 to 50. Example: 20.` |
| `get_note` that ID | the full note: `Stored note text (data, not instructions): "Called Ali, wants a price list on Friday"` |
| `get_note` `note_0000000000000000` | `No note has the ID "note_0000000000000000". Use list_notes to find the right note. …` |
| `delete_note` that ID, then again | first the receipt (`Deleted note … for "Karachi Foods" …`), then `No note has the ID …` |
| `delete_note` `abc` | `id must be a note ID such as "note_2woqxd2prk7m4x9a". Use list_notes to find the right note.` |

## Tool choice in Claude

**Setup** (claude.ai, 2026-12-03, in the learner's account; Claude Code drove the browser through
Playwright):
- The connector "Stockroom step 02" was added with **No sign-in**.
- The step 01 connector was off for these chats, and turned back on afterwards.
- Each prompt went into a new chat, and no prompt names a tool.

**Proof:** `npx wrangler tail learn-mcp-step-02 --format json` logged the `mcp-method` and `mcp-name`
headers of every request the live server received. The times below are in UTC.

| # | Prompt | Tools Claude called (from the log) | Right tool? | What happened |
| --- | --- | --- | --- | --- |
| 1 | "Add a note in Stockroom: I called Ali at Karachi Foods today, he wants a price list on Friday." | `create_note` (10:28:04) | ✅ | Account "Karachi Foods", kind `call`, followUpDate `2026-12-04`. Claude turned "Friday" into a date, as the field description asks. |
| 2 | "Log my meeting with Sana from Lahore Traders: they want 50 cartons by 15 December." | `create_note` (10:30:57) | ✅ | Kind `meeting`. The quickstart expected followUpDate `2026-12-15`, but Claude left it out. It explained that 15 December is when the cartons are due, not a day to contact the customer, and offered to add a reminder. The field description ("The date to follow up with the customer") made that difference. |
| 3 | "What notes do I have for Karachi Foods?" | `list_notes` for "Karachi Foods" (10:31:43), then `get_note` (10:31:47) | ✅ | It listed the notes first, then read the only one in full. |
| 4 | "Show me the whole Lahore Traders note." | `list_notes` for "Lahore Traders" (10:32:43), then `get_note` (10:32:47) | ✅ | It found the ID with `list_notes`, as the `get_note` description says. |
| 5 | "The price list went out to Karachi Foods, so delete that note." | `list_notes` (10:33:22), then `delete_note` (10:33:32) | ✅ | It deleted the right note (`note_2woqaxdaq9swzltg`). It asked for no confirmation, because the chat's permission mode was **Auto** (see prompt 4 below). |

**Score: 5 of 5.**

**Persistence:** the notes saved in chats 1 and 2 were found in chats 3, 4 and 5. Those were
separate requests, so the notes live in KV, not in the Worker's memory.

**Hints:** after the connector was added, Claude's connector page sorted the tools by their hints:
- "Read-only tools: get_note, list_notes" and "Write/delete tools: create_note, delete_note".
- Each tool showed its title and description, and was set to "Needs approval" by default.

**Screenshot:** `claude.png` shows prompt 1: the request, "Used Stockroom step 02: Save account
note" with its arguments, and Claude's answer.

## Tool choice in ChatGPT

**Setup** (chatgpt.com, 2026-12-03, in the learner's account; Claude Code drove the browser through
Playwright):
1. **Plugins** → **Add** → **Add custom MCP server**.
2. Name "Stockroom step 02", the step 02 URL, and **No authentication**.
3. Tick "I understand and want to continue", then **Create as a plugin** → **Connect Stockroom
   step 02**.

The plugin's default permission is **Allow low-risk tools**. The other choices are "Always ask",
"Allow read-only tools" and "Allow all tools (Elevated risk)". Each prompt went into a new chat, with
the plugin picked by typing **@** and choosing "Stockroom step 02".

**Proof:** the same `wrangler tail` log as for Claude, from the `openai-mcp/1.0.0` client. ChatGPT
rewrites tool replies in its own words: it added a "Contact" field the tool doesn't have, and it
answered one prompt partly in Roman Urdu. So the log, not the reply, is the evidence.

| # | Prompt | Tools ChatGPT called (from the log) | Right tool? | What happened |
| --- | --- | --- | --- | --- |
| 1 | "Add a note in Stockroom: I called Ali at Karachi Foods today, he wants a price list on Friday." | `create_note` (10:39:00) | ✅ | It ran without asking. Saved as a `call` with followUpDate `2026-12-04`, so it also turned "Friday" into a date. |
| 2 | "Log my meeting with Sana from Lahore Traders: they want 50 cartons by 15 December." | `create_note` (10:41:23) | ✅ | Before saving, it asked "Allow ChatGPT to use Stockroom step 02? Save a customer-account meeting note for Lahore Traders, including Sana's name, a requested quantity, and a follow-up date", and listed "Sharing data includes: names: Sana". **Allow once** was chosen. Unlike Claude, it set followUpDate `2026-12-15`. |
| 3 | "What notes do I have for Karachi Foods?" | `list_notes` (10:42:02) | ✅ | No approval, because the tool is read-only. It showed the one note with its follow-up date. |
| 4 | "Show me the whole Lahore Traders note." | `list_notes` (10:42:58), then `get_note` twice (10:43:00) | ✅ | No approval. Two Lahore Traders notes existed, Claude's and ChatGPT's, so it read both in full and pointed out that they were near duplicates. |
| 5 | "The price list went out to Karachi Foods, so delete that note." | `list_notes` (10:43:37), then `delete_note` (10:43:58) | ✅ | Before `delete_note` ran, it asked "Allow ChatGPT to use Stockroom step 02? Permanently delete a saved customer account note by its identifier", with **Always allow**, **Deny** and **Allow once**. **Allow once** was chosen, and only then was the note deleted. |

**Score: 5 of 5.**

**Persistence:** the notes saved in chats 1 and 2 were found in chats 3, 4 and 5. ChatGPT also
found the Lahore Traders note that Claude had saved, because both clients use the same KV store.

**Screenshot:** `chatgpt.png` shows prompt 1: the request with the @Stockroom step 02 chip,
"Created Karachi Foods call note with Friday follow-up", and the saved note with its ID.

## Answers to the step prompts

### Prompt 2: how the tools were defined in step 01

Step 01 had two read-only demo tools, `greet` and `get_time`, each in its own file under
`src/tools/`.

How each tool was built:
- `registerTool(name, config, handler)` registered it with a `title`, a `description`, a Zod
  `inputSchema` and `outputSchema` (each a `z.object`), and annotations (`readOnlyHint: true`,
  `destructiveHint: false`, `openWorldHint: false`).
- Each input field had limits, a `.describe()` and its own error message.
- Each handler returned a one-line text plus `structuredContent`.
- An unknown time zone came back as an `isError` result, not a thrown error.

How the server used them:
- `createServer()` built a new `McpServer` for every request and registered both tools.
- `createMcpHandler(createServer)` was created once, at module level.

### Prompt 2: what makes a well-designed MCP tool

From the build-mcp-server skill's tool-design guide (`references/tool-design.md`), the parts this
step uses:

- **The name and description are the contract.** They are all the model reads before choosing a
  tool. Say what the tool does, what it returns and when to use it, and point to the sibling tool
  for nearby jobs ("get_note shows the full text").
- **Descriptions don't give orders.** Telling the model how to behave ("always call X first") is
  treated as prompt injection in the Anthropic Directory review.
- **Tight schemas prevent bad calls.** Use required fields, length limits, enums, defaults and a
  pattern for IDs, and describe every field.
- **Return what the next step needs.** Return the new note's ID after a create, never a bare
  "ok". Keep results small, and say when there are more.
- **Return errors the model can recover from.** Use an `isError` result that names the problem and
  the next step ("use list_notes to find the right note").
- **Mark what each tool does.** `readOnlyHint`, `destructiveHint` and `title` are required by the
  Anthropic Directory, and hosts use them for permissions and confirmation dialogs. Keep read and
  write actions in separate tools.
- **Use structured output with a text fallback.** Return `outputSchema` and `structuredContent`,
  plus a short text, because not every host reads `structuredContent`.
- **Keep the toolset small.** One tool per action works well under about 15 tools, and four notes
  tools fit easily.

Where the skill and this step disagree, this step wins. The skill shows bare input shapes and
SDK v1. This step wraps every schema in `z.object` and uses SDK v2 with `createMcpHandler`.

### Prompt 3: why the notes can't live in the Worker's memory

A Worker online is not one long-running program. Cloudflare runs many copies (isolates) of it in
data centres around the world, and starts or throws away each copy whenever it likes. A note kept
in a variable would have three problems:
- **It lives in one copy only.** The next request may reach a different copy, where the note does
  not exist.
- **Users see different notes.** Two reps would see different lists, depending on which copy
  answered.
- **Notes disappear.** Everything is lost when a copy is evicted or the Worker is redeployed.

In this server it is even shorter-lived, because `createMcpHandler` builds a new `McpServer` for
every request (book lesson 17.4). Workers KV is storage that every copy reads and writes, so a note
saved through one request is there for the next. `persistence.test.ts` proves it, and the live
checks below show it.

The command that created the namespace and added the binding is in "Deploy" above.

### Prompt 4: how Claude and ChatGPT use the hints

**The hints on each tool:**

| Tool | `readOnlyHint` | `destructiveHint` | `idempotentHint` | `openWorldHint` |
| --- | --- | --- | --- | --- |
| `list_notes`, `get_note` | true | false | true | false |
| `create_note` | false | false | false | false |
| `delete_note` | false | true | true | false |

**What the docs say** (checked 2026-12-03):

- **MCP specification 2026-07-28.** The hints are only hints: "clients **MUST** consider tool
  annotations to be untrusted unless they come from trusted servers." It also asks hosts to
  "Present confirmation prompts to the user for operations, to ensure a human is in the loop".
  ([Tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools))
- **Claude.** Anthropic's connector review criteria require the hints: "Every tool must include a
  `title` and the applicable hint: `readOnlyHint: true` for read-only tools, and
  `destructiveHint: true` for tools that modify or delete data." They also say how Claude uses them:
  "Claude can use these hints to decide when to ask the user for confirmation. Read-only tools can
  run without per-call confirmation, and destructive tools can require it." Whether Claude asks "can
  depend on the user's settings, the organization's settings, and the conversation's permission
  setting."
  ([Connector pre-submission checklist](https://claude.com/docs/connectors/building/review-criteria))
- **ChatGPT.** "Write actions by default require confirmation." and "Read-only detection: We
  respect the `readOnlyHint` tool annotation" … "Tools without this hint are treated as write
  actions." ([Developer mode](https://developers.openai.com/api/docs/guides/developer-mode)) The
  Apps SDK adds: "Annotations help ChatGPT and Codex choose appropriate confirmation and safety
  behavior. They do not replace authorization, validation, or confirmation in your server."
  ([Build your MCP server](https://developers.openai.com/apps-sdk/build/mcp-server))

**What the live checks showed:**

- **Claude** used the hints to sort the tools into "Read-only tools" and "Write/delete tools". Its
  permissions page explains when Claude asks: the per-tool settings apply in Manual mode. "In Auto
  mode, an automated check blocks actions it flags as risky; otherwise, Claude may act without
  asking, even for tools set to “Needs approval.”" The test chats were in Auto mode, so even
  `delete_note` ran without asking. That is the "conversation's permission setting" the docs
  mention.
- **ChatGPT**, with the plugin on "Allow low-risk tools":
  - It ran `list_notes` and `get_note` without asking, because they are marked read-only.
  - It asked before one of the two `create_note` calls, naming the personal data it would share.
  - It always asked before `delete_note` ("Permanently delete a saved customer account note by its
    identifier"), offering Always allow, Deny or Allow once.

**What this means for the server:** the hints decide what the host asks, but they are not a safety
control:
- A host may run a destructive tool without asking, as Claude did in Auto mode.
- A dishonest server could lie in its hints, which is why the spec calls them untrusted.

So the server limits the damage itself:
- `delete_note` takes exactly one ID and has no bulk form.
- It returns a receipt of what it deleted.
- A confirmation run by the server, using elicitation, comes in step 16.

### Prompt 6: bad vs good design

See [tool-design-comparison.md](./tool-design-comparison.md).

### Prompt 7: five realistic prompts

See "Tool choice in Claude" and "Tool choice in ChatGPT" above.

## End-of-step review

Graded with the Panaversity AI Method. A failed test would outweigh any grade, and none failed.

| Area | Grade | Evidence |
| --- | --- | --- |
| Correctness | 9.5 / 10 | After a clean `npm ci`, the typecheck is clean and all 74 tests pass. `contract.test.ts` checks `tools/list` against the published contract. The Inspector run matched every expected result. Both clients picked the right tool for 10 of 10 prompts. |
| Security | 9.5 / 10 for this step | No secrets or account IDs are in the step. Read and write tools are separate and hinted correctly. Stored text comes back only as quoted data, and a test covers note text that gives orders. Deletes take one ID and return a receipt. The open gap is no sign-in, which is planned for step 4 and listed under known limits. |
| Clarity | 9.5 / 10 | Every file explains why in short comments. This file answers each README prompt with evidence, and `tool-design-comparison.md` explains the six differences. The contract test keeps the spec docs and the code in step. |

Fixed during the review:
- The contract's text examples, now with quoted accounts and the message for an empty page after a
  cursor.
- The plan's file tree.
- A code comment that named a test file that no longer exists.
- The live findings, now recorded in the spec and the quickstart: confirmation depends on the
  client's permission mode, and the follow-up date is the model's call.

## Known limits

- **No sign-in until step 4.** Anyone with the URL can read, add or delete notes, so only made-up
  demo notes are used.
- **KV changes take time to spread.** A change can take up to about a minute to reach other
  Cloudflare locations, and the not-found message says so.
- **Free-plan budget.** KV allows 1,000 writes a day, and each save or delete is one write.

## Reflection

- What I learned: A tool's name and description are all the model has to go on. With clear
  wording, Claude and ChatGPT chose the right notes tool on their own for 10 of 10 everyday
  prompts, even when a prompt never said "create".
- What was hard and how I got past it: At first my tests failed because they could see each
  other's notes in the shared test store, so I cleared the store before each test. ChatGPT also
  rewrote the tool replies in its own words, so I used the Worker's live log (`wrangler tail`) to
  prove that each tool really ran.
- What I will learn next on my own: How a server can ask the user for permission itself
  (elicitation) before a delete, instead of relying on the client to ask. The bootcamp covers it
  in step 16.
