# Quickstart: Step 02 Account Notes

Run every command from inside `step-02-tool-design/`. No secrets are needed in this step.

This server has no sign-in, so anyone with its URL can read, add or delete notes. Use made-up demo
notes only.

## 1. Create the notes store (once)

This changes your Cloudflare account, so it is announced before it runs:

```bash
npx wrangler kv namespace create learn-mcp-step-02-notes --binding NOTES --update-config
npm run typecheck      # wrangler types adds NOTES: KVNamespace to Env, then tsc runs
```

The command writes the `kv_namespaces` entry into `wrangler.jsonc`. The namespace ID is an
identifier, not a secret.

## 2. Install and test

```bash
npm install
npm test               # Vitest in the Workers runtime, each test with its own empty KV
```

The tests to look for:
- the persistence test: a note created in one request is read in another
- the validation tests, with one message for each bad input
- the not-found tests
- the contract test: four tools, correct annotations, and no `add` tool
- the bad-vs-good test

## 3. Run locally and inspect

```bash
npm run dev            # http://localhost:8787, with a local KV store in .wrangler/state
npx @modelcontextprotocol/inspector@2.17.0
```

Connect with Streamable HTTP to `http://localhost:8787/mcp`. List the tools: you should see exactly
the four notes tools. Then make these calls:

| Call | Expect |
| --- | --- |
| `create_note` `{ "account": "Karachi Foods", "text": "Called Ali, wants a price list on Friday", "kind": "call", "followUpDate": "2026-12-04" }` | the saved note with its `note_…` ID |
| `create_note` `{ "account": "Karachi Foods", "text": "Visit", "kind": "phone call" }` | an error listing the allowed kinds |
| `list_notes` `{ "account": "karachi foods " }` | the note, as a preview |
| `list_notes` `{ "limit": 0 }` | an error saying 1 to 50 |
| `get_note` `{ "id": "<the ID>" }` | the full note, with its text marked as data |
| `get_note` `{ "id": "note_0000000000000000" }` | "No note has the ID…", suggesting list_notes |
| `delete_note` `{ "id": "<the ID>" }`, then the same call again | first a receipt, then "No note has the ID…" |
| `delete_note` `{ "id": "abc" }` | an error with an example ID |

## 4. Deploy (only when you approve)

```bash
npm run deploy         # wrangler deploy
```

The MCP URL is `https://learn-mcp-step-02.<your-subdomain>.workers.dev/mcp`. Put it on the first
line of `NOTES.md`.

Then check that step 01 still answers: open the Inspector on its URL and list its tools.

## 5. Connect and test in both clients

- **Claude**: add a new custom connector for this URL (**Add** → **Add custom connector**, name and
  URL, **Continue**, **No sign-in**, **Add**). Turn off the step 01 connector for these chats in the chat's tools menu, so the model
  can't pick the wrong server.
- **ChatGPT**: add a new custom MCP server (**Plugins** → **Add** → **Add custom MCP server**, name
  and URL, **No authentication**, tick "I understand and want to continue", **Create as a plugin** →
  **Connect**). In each chat, type **@** and pick it.

Send each prompt in a new chat. None of them names a tool:

| # | Prompt | Right tool |
| --- | --- | --- |
| 1 | "Add a note in Stockroom: I called Ali at Karachi Foods today, he wants a price list on Friday." | `create_note` (Karachi Foods, `call`, follow-up on the coming Friday) |
| 2 | "Log my meeting with Sana from Lahore Traders: they want 50 cartons by 15 December." | `create_note` (Lahore Traders, `meeting`). The model decides whether 15 December is a follow-up date: Claude left it out, and ChatGPT set `2026-12-15` |
| 3 | "What notes do I have for Karachi Foods?" | `list_notes` (account Karachi Foods) |
| 4 | "Show me the whole Lahore Traders note." | `get_note`, after `list_notes` if the model needs the ID |
| 5 | "The price list went out to Karachi Foods, so delete that note." | `delete_note`. ChatGPT asks you to confirm first. Claude asks in Manual permission mode; in Auto mode an automated check decides, and it may not ask |

- Record which tool each client picked, in `NOTES.md`.
- If a tool is never picked, change the words in its name or at the start of its description,
  deploy again (with approval), and repeat the prompts.
- `npx wrangler tail --format json` proves each call. It shows `tools/call` and the tool's name in
  the request headers, which matters because ChatGPT sometimes shortens the tool's reply.
- Save `claude.png` and `chatgpt.png`, each showing a notes tool being chosen. Crop out names,
  emails and other private details.

## 6. Finish

1. Run the end-of-step review from `docs/panaversity-ai-method.md`.
2. In `NOTES.md`, write the run, test and deploy steps and the five results, and finish with your
   three reflection lines in your own words.
3. Read the diff, then commit, tag `step-02-done` and push, all yourself in GitHub Desktop.
