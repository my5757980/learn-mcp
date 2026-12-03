https://learn-mcp-step-03.yaseen-fde.workers.dev/mcp

# Step 03 notes: resources and prompts

**Done when:** in Claude, a note can be attached from the live server and `summarize_notes` runs
and produces a summary, the MCP Inspector lists and reads a note resource and gets the prompt from
the live `/mcp` address, the step 02 notes tools still work in both clients, NOTES.md records how
ChatGPT shows resources and prompts, and no secret is committed.

**Answer: yes.**
- **A note attached in Claude, and `summarize_notes` run.** In claude.ai a note from the live
  server was attached, and Claude answered from its text. The prompt produced a summary with no tag
  and with the tag `meeting`. See "Live checks in claude.ai".
- **The Inspector lists and reads a note and gets the prompt from the live URL.** Both its command
  line and its web app did. See "Live checks with the MCP Inspector" and "Inspector screenshots".
- **The step 02 notes tools still work in both clients.** claude.ai called `list_notes` and
  `get_note` during the prompt runs, and ChatGPT answered from `list_notes`. `create_note` and
  `delete_note` worked live through the Inspector and curl. The Worker's log proves the client
  calls.
- **How ChatGPT shows resources and prompts is recorded.** It shows neither. See "Live checks in
  ChatGPT".
- **No secret is in the step.** A search on 2026-12-03 found no tokens, keys, account IDs or
  emails. The only config file is `.dev.vars.example`, and the KV namespace ID in `wrangler.jsonc`
  is an identifier, not a secret.

Stockroom's account notes for sales reps, now reachable three ways: the four step 02 tools
(`create_note`, `list_notes`, `get_note`, `delete_note`), one resource per note at `note://{id}`,
and one prompt, `summarize_notes`. Notes are stored in Workers KV (binding `NOTES`, namespace
`learn-mcp-step-03-notes`, this step's own). There is no sign-in until step 4, so use made-up demo
notes only.

## Run

```bash
cd step-03-resources-and-prompts
npm ci                 # installs exactly what package-lock.json lists
npm run dev            # http://localhost:8787/mcp, with a local KV store in .wrangler/state
```

## Test

```bash
npm run typecheck      # wrangler types && tsc
npm test               # 109 tests in 11 files, in the Workers runtime
```

The test files, with their test counts:
- `resources.test.ts` (16): the `note://{id}` template, the list (newest first, 50 a page, a bad
  page marker refused), reading a note, Urdu and emoji, and the not-found and bad-address
  messages. 2025-era clients can list and read too.
- `prompt.test.ts` (15): the prompt's exact text with a fixed clock, with and without a tag;
  `prompts/list`; that the message holds no note text; the tag error; and tag suggestions.
- `notifications.test.ts` (5): `subscriptions/listen` honors only the resource list, and
  `list_changed` arrives within 2 seconds after a save and after a delete, but not when nothing
  changed. A closed listener never holds up a tool.
- `contract.test.ts` (18): `tools/list`, the input and output schemas and the server's
  capabilities match the contract.
- `create-get.test.ts` (19), `list.test.ts` (12) and `delete.test.ts` (4): the four tools from
  step 02.
- `persistence.test.ts` (2): a note saved through one connection is read through another, and 20
  notes saved at once are all kept.
- `notes-text.test.ts` (10), `ids.test.ts` (5) and `smoke.test.ts` (3): the text helpers, the
  note IDs, and the server answering at `/mcp`, and 404 elsewhere.

On 2026-12-03 a clean `npm ci`, then the typecheck and all 109 tests, passed.

**A local warning you can ignore:** the Urdu tests print a warning that a `CF-KV-Metadata` header
contains non-ASCII characters. The local runtime passes KV metadata in a header, and it still
stores the text correctly, as step 02 found. Step 02 also checked a live Urdu note.

## Local checks with the MCP Inspector

On 2026-12-03, after the clean `npm ci`, the quickstart's command-line checks ran against
`npm run dev`, with `npx -y @modelcontextprotocol/inspector@2.17.0 --cli`:

| Check | Result |
| --- | --- |
| `tools/call create_note` (Karachi Foods, call) | saved, with a new note ID |
| `resources/templates/list` | one template, `note` at `note://{id}` |
| `resources/list` | the new note, titled `Karachi Foods (call, 2026-12-03)` |
| `resources/read` of the new note | its exact text, as `text/plain` |
| `resources/read` of `note://note_0000000000000000` | the error: "No saved note has the address …", with how to recover |
| `prompts/list` | one prompt, `summarize_notes`, with one optional argument, `tag` |
| `prompts/get`, no tag | "Summary of the account notes saved in the last 7 days." |
| `prompts/get`, `tag=meeting` | "Summary of the meeting notes saved in the last 7 days." |
| `prompts/get`, `tag=phone call` | the error: "The tag must be one of: call, meeting, email, visit, other …" |

The two curl commands under README prompt 3 below showed the list-changed notification locally.

## Deploy

The notes store was created once, with the learner's approval. Its ID went into `wrangler.jsonc`
under `kv_namespaces`, binding `NOTES`:

```bash
npx wrangler kv namespace create learn-mcp-step-03-notes
npm run deploy         # wrangler deploy, only with the learner's approval
```

Deployed on 2026-12-03 as version `dd87d98e`. After the deploy, steps 01 and 02 still answer at
their own URLs.

## The three MCP primitives and who controls each

The MCP specification (version 2026-07-28, read on 2026-12-03) gives each primitive a different
controller:

| Primitive | Who picks it | What the spec says | In this server |
| --- | --- | --- | --- |
| Tool | The **model** | "Tools in MCP are designed to be **model-controlled**, meaning that the language model can discover and invoke tools automatically based on its contextual understanding and the user's prompts." ([Tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)) | `create_note`, `list_notes`, `get_note`, `delete_note` |
| Resource | The **app or user** | "Resources in MCP are designed to be **application-driven**, with host applications determining how to incorporate context based on their needs." ([Resources](https://modelcontextprotocol.io/specification/2026-07-28/server/resources)) | each note, at `note://{id}` |
| Prompt | The **user** | "Prompts are designed to be **user-controlled**, meaning they are exposed from servers to clients with the intention of the user being able to explicitly select them for use." ([Prompts](https://modelcontextprotocol.io/specification/2026-07-28/server/prompts)) | `summarize_notes` |

What that means for Stockroom:
- **Tools** are for actions and for questions where the model chooses the inputs, such as "save
  this note" or "what did I log for Karachi Foods?". The model decides when to call them.
- **Resources** are for data the rep wants to add on purpose. A rep attaches one note to a chat,
  and the app reads it. The model doesn't decide to fetch it. The spec adds that "Resource
  templates allow servers to expose parameterized resources using URI templates", so one template,
  `note://{id}`, covers every note.
- **Prompts** are for a task a person starts by choice, such as the manager's weekly summary. The
  spec says "Typically, prompts would be triggered through user-initiated commands in the user
  interface", for example as slash commands.

The build-mcp-server skill's reference (`resources-and-prompts.md`) teaches the same split. Where
it differs from this step, the step wins:
- The skill imports from `@modelcontextprotocol/sdk` (SDK v1). This step uses
  `@modelcontextprotocol/server` (SDK v2).
- The skill passes a bare shape as a prompt's `argsSchema`. SDK v2 deprecates that, so this step
  wraps it in `z.object(...)`.
- The skill watches single resources with `subscribe: true`. Notes can't be edited, so there is
  nothing to watch per note. This step only announces that the list changed: "servers that
  declared the `listChanged` capability **SHOULD** send a notification to clients that have opened
  a `subscriptions/listen` stream with `resourcesListChanged: true`" (spec, Resources).

## Plan for this step

The full plan is in [plan.md](../specs/step-03-resources-and-prompts/plan.md). In short:

1. Copy step 02 into this folder as `learn-mcp-step-03`, with its own KV namespace,
   `learn-mcp-step-03-notes`.
2. Declare only what the server delivers: the resource list can change, and the tool and prompt
   lists can't.
3. Publish notes as resources. The template is `note://{id}`. The list is paged at 50, newest
   first, and each entry's title shows the account, kind and date. Reading a note returns its text.
4. Add one prompt, `summarize_notes`. Its optional `tag` is a note kind (call, meeting, email,
   visit or other), with suggestions as you type. Its message tells the model to gather the last
   7 days with the notes tools and resources. It holds no note text itself.
5. After each successful save or delete, announce that the resource list changed.
6. Write the tests first for each part, check locally with the MCP Inspector and curl, deploy once
   with the learner's approval, then check live in claude.ai, Claude Desktop, ChatGPT and the
   Inspector.

## Telling clients when the notes change (README prompt 3)

After `create_note` saves a note, or `delete_note` removes one, the tool calls
`handler.notify.resourcesChanged()` (wired in `src/index.ts`). The handler then sends
`notifications/resources/list_changed` down every open `subscriptions/listen` stream that asked for
`resourcesListChanged`.

**Why only clients with an open `subscriptions/listen` stream on the same handler get it:**
- The 2026-07-28 spec has no sessions, so the server can't reach a client whenever it likes. It can
  only write to a stream that the client holds open, and `subscriptions/listen` is that stream.
- `createMcpHandler` keeps its listeners in memory, inside one handler in one running copy
  (isolate) of the Worker. `notify.resourcesChanged()` writes only to streams held by that copy.
  Agents 0.34.1 has no option for a shared bus: passing `bus` is rejected.
- Cloudflare can run many copies of the Worker. A save handled by one copy can't reach a stream
  held by another.
- Clients from the 2025 era have no `subscriptions/listen`, so they can't listen at all.

**Why that is fine for this step:**
- The notification is only a hint to read the list again, and nothing depends on it. Every
  `resources/list` reads KV fresh, so a client that misses a hint still sees the change the next
  time it lists.
- Reaching every listener reliably needs one shared place that holds the streams, such as a
  Durable Object (step 11), or the Events extension (step 15).

**The demo**, run against `npm run dev` (the commands are also in the plan's quickstart):

Terminal A holds a listening stream open. `-N` makes curl print each frame as it arrives.

```bash
curl -N http://localhost:8787/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: subscriptions/listen' \
  -d '{"jsonrpc":"2.0","id":"listen-1","method":"subscriptions/listen","params":{"notifications":{"resourcesListChanged":true},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"curl","version":"1.0.0"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```

Terminal B saves a note while A is open:

```bash
curl http://localhost:8787/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: tools/call' \
  -H 'Mcp-Name: create_note' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"create_note","arguments":{"account":"Karachi Foods","text":"Visited the warehouse","kind":"visit"},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"curl","version":"1.0.0"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```

B answered `Saved note note_2woq6trg45l8me7k for "Karachi Foods" (visit).` Then a `delete_note`
call for that ID removed it. Terminal A printed the acknowledgement, then one `list_changed` after
the save and one after the delete:

```text
event: message
data: {"jsonrpc":"2.0","method":"notifications/subscriptions/acknowledged","params":{"notifications":{"resourcesListChanged":true},"_meta":{"io.modelcontextprotocol/subscriptionId":"listen-1"}}}

event: message
data: {"jsonrpc":"2.0","method":"notifications/resources/list_changed","params":{"_meta":{"io.modelcontextprotocol/subscriptionId":"listen-1"}}}

event: message
data: {"jsonrpc":"2.0","method":"notifications/resources/list_changed","params":{"_meta":{"io.modelcontextprotocol/subscriptionId":"listen-1"}}}
```

What else was found:
- The same two commands against the live URL printed the same three frames. That time, both
  requests reached the same running copy, which is likely when traffic is low but not promised.
- claude.ai opens a `subscriptions/listen` stream during each chat turn that uses the server (see
  the claude.ai checks below).
- In the tests, the Vitest plugin refused the write from one request into another request's stream
  ("Cannot perform I/O on behalf of a different request"), although `npm run dev` and the live
  Worker allow it. So `test/notifications.test.ts` calls the Worker's `fetch` directly, which keeps
  a test's requests in one request.

## Why prompts are rarely used, and how a skill over MCP differs (README prompt 4)

**Why MCP prompts are rarely used today:**
- A prompt waits for a person. The spec says prompts are "user-controlled, meaning they are exposed
  from servers to clients with the intention of the user being able to explicitly select them for
  use" ([Prompts](https://modelcontextprotocol.io/specification/2026-07-28/server/prompts)). The
  model can't choose one, so a prompt helps only a user who knows it exists and goes looking for
  it.
- Clients show prompts in different places, or not at all. This step's live checks found it:
  claude.ai lists `summarize_notes` under "+" then **Plugins**, not in the "/" menu, and never asks
  for tag suggestions. ChatGPT never asks the server for its prompts.
- A prompt is one fixed message with arguments filled in. It can't bring files, or load more
  detail only when the work needs it.
- So this bootcamp keeps prompts to this step. AGENTS.md says "Prompts are still in the spec but
  rarely used", and teaches skills in step 10 for reusable procedures.

**How a skill served over MCP (step 10) differs.** The quotes are from the
[step 10 README](../step-10-skills-over-mcp/README.md):

| | MCP prompt (`summarize_notes`) | Skill over MCP (step 10) |
| --- | --- | --- |
| Who picks it | The user, from a menu | The model: "Packaged procedural knowledge the model can load on demand" |
| When it loads | All at once, when the user picks it | Little by little: "Short metadata up front, with the full instructions only when needed" |
| What it holds | One message, built from the arguments | "instructions (and optional files) that teach the model how to do a job well" |
| Trust | The user picked it, so it runs | "the client checks a skill and may ask the user to approve it, and approves it again when its content changes" |
| Per company | The same for everyone | A server that knows its callers can serve "a shared playbook to everyone *and* a skill built for each company" |

**Why a skill works better across clients:** a skill doesn't need each client to build a menu. A
client that supports the extension lets the model load the skill when the task matches, so the
same playbook, "versioned next to the tools", reaches every connected client. A prompt depends on
each client's interface, and this step saw two clients treat the same prompt in two different
ways. One caution, from the step 10 README: Skills over MCP is still a Beta extension, with
public beta support in Claude and Claude Code announced on November 24, 2026, and partial support
in ChatGPT.

## Tool, resource or prompt? (README prompt 5)

| Feature | Primitive | Why |
| --- | --- | --- |
| `create_note` | Tool | It changes data, and the model decides when to call it, for example after "save this note". |
| `list_notes` | Tool | The model picks the filters (account, page) to answer a question. It is also the only way ChatGPT reaches the notes. |
| `get_note` | Tool | The model needs a note's full text when a preview isn't enough. Resources are read by the app, not chosen by the model, so this overlaps the resource on purpose. |
| `delete_note` | Tool | A destructive action that the model takes when asked, marked `destructiveHint`. |
| `note://{id}` and its `note` template | Resource | A note is data that a person adds to a chat on purpose. It is read-only, and one template covers every note. |
| `summarize_notes` | Prompt | A weekly summary is a task a person starts by choice. It holds no note text: it tells the model to gather the notes with the tools and resources. |
| List-changed notification | None of the three | It is a message from the server, allowed by declaring `resources.listChanged: true`. It is only a hint to read the list again. |

**What should move:** nothing has to. Each feature sits with the one who controls it. Worth adding
later:
- `resource_link` blocks in `list_notes` results, pointing at each `note://` address, so a client
  can offer each listed note to open or attach.
- An account-level resource, for example a template per account, to attach all of one account's
  notes at once. It needs a size limit, and account names would have to be encoded in the address.
- Don't turn `summarize_notes` into a tool. The model would then start the weekly summary by
  itself, and in step 10 this kind of procedure becomes a skill instead.

## How to attach a note and run the prompt in each client (README prompt 6)

What each client showed on 2026-12-03 (details in the live checks below):

- **claude.ai**:
  1. Add the server: on the **Plugins** page, **Add**, then **Add custom connector**. Paste the
     live URL, choose **Continue**, give it a name, then **Add**. claude.ai checks the server and
     finds that it needs no sign-in. Then turn off any connector with the same tool names (step
     02's) in the chat box, under "+", then **Plugins**, then **Connectors**, so the model calls
     this one.
  2. Attach a note: in the chat box, "+" then **Plugins** then **Files**, then pick a note such as
     `Karachi Foods (call, 2026-12-03)`. It is added as a text attachment, and then you ask about
     it.
  3. Run the prompt: "+" then **Plugins**, then "Summarize this week's notes". Fill in the
     optional **Tag** (it shows no suggestions), choose **Add prompt**, then send. It isn't in the
     "/" menu.
- **Claude Desktop**: it uses the same connectors as claude.ai. See "Claude Desktop check" below.
- **ChatGPT**:
  1. Add the server: **Plugins**, **Add**, **Add custom MCP server**, the live URL, **No
     authentication**, then **Create as a plugin** and **Connect**.
  2. Pick it with "@" in a new chat and ask in words, for example "What notes do I have for
     Karachi Foods?". ChatGPT uses the tools only: there are no notes to attach and no prompt to
     run.
- **MCP Inspector**, for any client that doesn't show resources or prompts: run
  `npx -y @modelcontextprotocol/inspector@2.17.0`, choose **Add Servers**, then **Add manually**
  with the transport `streamable-http` and the live URL, then connect.
  - **Resources** lists the notes and reads one.
  - **Prompts** gets `summarize_notes`, and suggests tags as you type.
  - Without the web app: `npx -y @modelcontextprotocol/inspector@2.17.0 --cli <url> --method
    resources/list`, or `--method prompts/get --prompt-name summarize_notes --prompt-args
    tag=meeting`.

## Live checks with the MCP Inspector

Run on 2026-12-03 at about 14:25 UTC with `npx -y @modelcontextprotocol/inspector@2.17.0 --cli`
against the live URL, right after the deploy (version `dd87d98e-3b0d-4645-a4ea-5677778a9d9a`).

| Check | Result |
| --- | --- |
| `tools/list` | the four step 02 tools: `create_note`, `list_notes`, `get_note`, `delete_note` |
| `resources/templates/list` | one template, `note` at `note://{id}`, titled "Account note", `text/plain` |
| `resources/list` | the four demo notes, newest first, titled like `Karachi Foods (call, 2026-12-03)` |
| `resources/read` of the Karachi Foods call note | its exact text: "Called Ali, wants a price list on Friday" |
| `prompts/list` | one prompt, `summarize_notes`, with one optional argument, `tag` |
| `prompts/get`, no tag | "Summary of the account notes saved in the last 7 days.", window 2026-11-26 14:24 to 2026-12-03 14:24 UTC |
| `prompts/get`, `tag=meeting` | "Summary of the meeting notes saved in the last 7 days." |
| Step 02 live `tools/list` | still the four notes tools |
| Step 01 live `tools/list` | still `greet` and `get_time` |

**Demo notes** (made up, saved through `create_note` so graders find notes to attach):
- Islamabad Mart, email
- Lahore Traders, meeting, follow-up 2026-12-07
- Karachi Foods, meeting, follow-up 2026-12-08
- Karachi Foods, call: "Called Ali, wants a price list on Friday", follow-up 2026-12-04

## Live checks in claude.ai

Run on 2026-12-03 from 14:33 to 14:46 UTC in the learner's claude.ai account, driven with
Playwright, while `wrangler tail` logged every request (user agent `Claude-User`).

**Setup:** step 02's connector was turned off first, because its tools have the same names. Then
the live URL was added as a custom connector named "Stockroom step 03". claude.ai detected that it
needs no sign-in and listed the four tools.

| Check | What claude.ai showed | Requests in the log |
| --- | --- | --- |
| Connect | "Connected to Stockroom step 03" | `server/discover`, `tools/list`, `prompts/list`, `resources/list` |
| Find the notes | In the chat box, "+" then **Plugins** then **Files** lists the four demo notes by title, for example `Karachi Foods (call, 2026-12-03)` | none: the menu uses the list fetched at connect |
| Attach a note | The note became a text attachment named by its ID. Asked "What did Ali ask for? Answer only from the attached note.", Claude answered: "Ali asked for a price list. The note says he wants it "on Friday."" | `resources/read` of `note://note_2woq2jksmury2a2x` |
| Find the prompt | "+" then **Plugins** lists "Summarize this week's notes" under Stockroom step 03. The "/" menu doesn't list it; it lists only skills. Picking it opens "Enter prompt inputs" with the description and an optional **Tag** box | none |
| Prompt, no tag | Added as a 15-line text attachment, `summarize_notes_text`. Sending it gave all four notes grouped by account, with the follow-ups on 2026-12-04, 2026-12-07 and 2026-12-08 | `prompts/get`, then `tools/call` `list_notes`, `resources/list` and four `tools/call` `get_note` |
| Prompt, tag `meeting` | Only the two meeting notes, Karachi Foods and Lahore Traders. Claude said it left out the call and the email | `prompts/get`, then `tools/call` `list_notes`, `resources/list` and two `tools/call` `get_note` |
| Tag suggestions | Typing `m` in the Tag box showed no suggestions | no `completion/complete` request |
| List-changed stream | Nothing visible | During each prompt run claude.ai opened a `subscriptions/listen` stream. It stayed open about 70 to 75 seconds, until claude.ai closed it |

Evidence: [claude.png](claude.png) shows the Files menu and the answer from the attached note.
[claude-prompt.png](claude-prompt.png) shows the prompt run with no tag and with `meeting`.

## Live checks in ChatGPT

Run on 2026-12-03 from 15:02 to 15:06 UTC in the learner's ChatGPT account (Free plan), driven
with Playwright, while `wrangler tail` logged every request (user agent `openai-mcp/1.0.0`).

**Setup:** in **Plugins**, **Add**, then **Add custom MCP server**, with the name "Stockroom step
03", the live URL and **No authentication**. Then **Create as a plugin** and **Connect**.

| Check | What ChatGPT showed | Requests in the log |
| --- | --- | --- |
| Connect | "Stockroom step 03 is now connected" | `server/discover` and `tools/list` only, with no `resources/list` or `prompts/list` |
| Find the notes | Nothing to attach. The "@" menu and the "+" menu list the plugin itself, and picking it only adds it to the message | none |
| Find the prompt | Not shown anywhere: no menu entry and no slash command | none |
| Tools | With the plugin picked, asked "What notes do I have for Karachi Foods?". ChatGPT answered with both Karachi Foods notes, the call and the meeting, with their follow-up dates | `tools/call` `list_notes` |

So on 2026-12-03 ChatGPT uses only an MCP server's tools; it never asks for the resources or the
prompt. Notes stay reachable there through `list_notes` and `get_note`, which is one reason this
step keeps the tools beside the resources.

Evidence: [chatgpt.png](chatgpt.png) shows the answer from `list_notes`.

## Inspector screenshots, because ChatGPT shows neither

Because ChatGPT showed neither the notes nor the prompt, the same live server was also checked in
the MCP Inspector's web app (`npx -y @modelcontextprotocol/inspector@2.17.0`), connected over
Streamable HTTP, on 2026-12-03 from about 15:12 to 15:18 UTC.

- **Resources** ([inspector-resources.png](inspector-resources.png)):
  - The list shows the four notes by title, and the `Account note` template.
  - Reading the Karachi Foods call note returned `note://note_2woq2jksmury2a2x` as `text/plain`:
    "Called Ali, wants a price list on Friday".
  - The first read failed with "fetch failed" after about 11 seconds. The next two reads worked,
    in about 2 seconds and then in under 1 second. The log stream from Cloudflare dropped in the
    same minutes, so the cause was probably this computer's connection, not the server.
- **Prompt** ([inspector-prompt.png](inspector-prompt.png)):
  - Typing `m` in the tag box brought the suggestion `meeting`, from a `completion/complete`
    request.
  - Getting `summarize_notes` with `tag=meeting` returned the message for the notes created from
    2026-11-26 15:18 to 2026-12-03 15:18 UTC, keeping only notes whose kind is "meeting".

## Claude Desktop check

Partly checked on 2026-12-03, from about 16:10 to 16:17 UTC, in Claude for Windows (Microsoft
Store version 1.24012.11.0). The learner signed in, and then Claude drove the app at the learner's
request, with screenshots and mouse clicks, while `wrangler tail` logged the requests.

| Check | What Desktop showed | Requests in the log |
| --- | --- | --- |
| Connectors | "+", then **Plugins**, then **Connectors** showed the same switches as claude.ai: step 01 and step 03 on, step 02 off | none |
| Find the notes and the prompt | **Plugins** lists **Files** and "Summarize this week's notes", in the same places as claude.ai | Opening **Files** sent `resources/templates/list` (16:13:55 UTC) |
| Attach a note, run the prompt | Not finished. The terminal kept taking the focus from the app, and then the app's window stayed blank for over a minute on this computer's slow connection | none |

So Desktop offers the notes and the prompt in the same menus as claude.ai, and it shares the
account's connectors and their switches. The full attach and prompt run were proven in claude.ai.

## Screenshots

All are cropped, so they show no name or email.

| File | What it shows |
| --- | --- |
| [claude.png](claude.png) | claude.ai's **Files** menu listing the four demo notes, and Claude's answer from the attached Karachi Foods call note |
| [claude-prompt.png](claude-prompt.png) | `summarize_notes` run in claude.ai with no tag (four notes) and with `meeting` (two notes) |
| [chatgpt.png](chatgpt.png) | ChatGPT answering "What notes do I have for Karachi Foods?" with `list_notes`; it shows no resources or prompts |
| [inspector-resources.png](inspector-resources.png) | The Inspector web app listing the four note resources and the template, and reading the Karachi Foods call note |
| [inspector-prompt.png](inspector-prompt.png) | The Inspector web app getting `summarize_notes` with `tag=meeting`, after it suggested `meeting` |

## End-of-step review

Graded with the Panaversity AI Method on 2026-12-03. A failed test would outweigh any grade, and
none failed. Step 03 is not a milestone, so it needs no second-AI review or defence video.

| Area | Grade | Evidence |
| --- | --- | --- |
| Correctness | 9.5 / 10 | After a clean `npm ci`, the typecheck is clean and all 109 tests pass. The local and live Inspector checks matched every expected result, including both error cases. The notification arrived locally and live. claude.ai attached a note and ran the prompt with and without a tag, and the Worker's log proves each request. Claude Desktop was only partly checked: its menus match claude.ai. |
| Security | 9.5 / 10 for this step | No secrets, account IDs or emails are in the step. Resources are read-only. An error message quotes the address as JSON, cut at 120 characters. The prompt holds no note text, and tells the model to treat notes as data. A notification carries no note data, and a failed announcement never fails a tool or logs request data. The screenshots are cropped. The open gap is no sign-in, planned for step 4 and listed under known limits. |
| Clarity | 9.5 / 10 | Comments explain why, for example why `resources/list` is replaced and why the prompt's arguments are built once. This file answers each README prompt with evidence, and the quickstart now matches what the clients really showed. |

Fixed during the review:
- The quickstart: where claude.ai really shows the notes and the prompt, the second claude.ai
  screenshot, and a pointer to the real curl output in this file.
- This file: the Inspector retry times, read again from the screenshot.

The README's submission checklist:
- **Checked:** the code is only in this folder; no secrets (`.dev.vars.example` only); deployed,
  with a working `/mcp`; works in claude.ai; ChatGPT's behaviour recorded; `claude.png`,
  `chatgpt.png` and three more screenshots, cropped; the live URL on the first line.
- **Done at hand-off:** the Reflection, from the learner's own choices. Then the fork sync, the
  commit, the `step-03-done` tag and the push, which the learner asked Claude to run.
- **Later:** the submission form is filled in once, after the last step and before 13 Dec, as
  decided at steps 01 and 02.

## Known limits

- **No sign-in until step 4.** Anyone with the URL can list, read, add or delete notes, through the
  tools and the resources, so only made-up demo notes are used.
- **Notifications reach only the same running copy.** A client listening on another copy of the
  Worker misses the hint. Lists are always read fresh, so it sees the change at its next list.
- **KV changes take time to spread.** A save or delete can take up to about 60 seconds to reach
  other Cloudflare locations. Until then a list may miss a new note, and the not-found message
  says so.
- **Client support varies.** On 2026-12-03 claude.ai showed both resources and the prompt, but
  gave no tag suggestions, and ChatGPT showed neither. Only the tools work in every client.
- **Free-plan budget.** KV allows 1,000 writes a day, and each save or delete is one write.

## Reflection

- What I learned: Not every client shows the same thing. In claude.ai I could attach a note and run
  the prompt, but ChatGPT used only the tools, so the tools stay the one path that works in every
  client.
- What was hard and how I got past it: ChatGPT showed neither the notes nor the prompt, so I proved
  the resources and the prompt with screenshots from the MCP Inspector instead.
- What I will learn next on my own: Skills over MCP (step 10), where the model loads a playbook by
  itself when it needs one, instead of a prompt the user has to pick from a menu.
