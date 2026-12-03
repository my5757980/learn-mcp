# Quickstart: Step 03 Resources and Prompts

All commands run in Git Bash, from `step-03-resources-and-prompts/`, unless a step says otherwise.
Claude runs the commands. The learner approves the account change and the deploy, and handles
sign-ins.

## 1. Set up the step (once)

1. Copy step 02 as research R13 lists it, then rename `learn-mcp-step-02` to `learn-mcp-step-03`.
2. After the learner approves it, create this step's own notes store:
   ```bash
   npx wrangler kv namespace create learn-mcp-step-03-notes
   ```
   Put the printed `id` in `wrangler.jsonc` under `kv_namespaces` (binding `NOTES`). It is an
   identifier, not a secret.
3. Install, then check:
   ```bash
   npm install
   npm run typecheck
   npm test
   ```
   Every step 02 test must pass before any step 03 change.

## 2. Check locally with the MCP Inspector

```bash
npm run dev    # serves http://localhost:8787/mcp
```

In a second terminal:

```bash
I="npx -y @modelcontextprotocol/inspector@2.17.0 --cli http://localhost:8787/mcp"
$I --method tools/call --tool-name create_note --tool-arg account="Karachi Foods" --tool-arg "text=Called Ali, wants a price list on Friday" --tool-arg kind=call
$I --method resources/templates/list
$I --method resources/list
$I --method resources/read --uri note://<id from the list>
$I --method prompts/list
$I --method prompts/get --prompt-name summarize_notes
$I --method prompts/get --prompt-name summarize_notes --prompt-args tag=meeting
$I --method prompts/get --prompt-name summarize_notes --prompt-args "tag=phone call"   # expect the tag error
$I --method resources/read --uri note://note_0000000000000000                     # expect not-found
```

## 3. Watch the list-changed notification arrive (README prompt 3)

**Terminal A** holds a listening stream open. `-N` makes curl print each frame as it arrives.

```bash
curl -N http://localhost:8787/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: subscriptions/listen' \
  -d '{"jsonrpc":"2.0","id":"listen-1","method":"subscriptions/listen","params":{"notifications":{"resourcesListChanged":true},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"curl","version":"1.0.0"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```

You should see:
- First, `notifications/subscriptions/acknowledged` with `{"resourcesListChanged":true}`.
- Then a `: keepalive` comment every 15 seconds, which keeps the stream open.

**Terminal B** saves a note while A is open:

```bash
curl http://localhost:8787/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: tools/call' \
  -H 'Mcp-Name: create_note' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"create_note","arguments":{"account":"Karachi Foods","text":"Visited the warehouse","kind":"visit"},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"curl","version":"1.0.0"},"io.modelcontextprotocol/clientCapabilities":{}}}}'
```

Terminal A then prints
`notifications/resources/list_changed` with `"io.modelcontextprotocol/subscriptionId":"listen-1"`.
A `delete_note` call in B prints a second one. These commands were run on 2026-12-03, and their
real output is in NOTES.md.

**Why it works locally**: `wrangler dev` runs one Worker instance, so both requests reach the same
handler. In production they may reach different instances, so the notification is only a hint
(research R1).

## 4. Deploy (only after the learner says yes)

```bash
npm run deploy    # learn-mcp-step-03 → https://learn-mcp-step-03.yaseen-fde.workers.dev/mcp
```

Then:
- Repeat section 2 against the live `/mcp`.
- Check that steps 01 and 02 still answer at their own addresses.
- Seed a small demo set through `create_note`, so graders find notes to attach: two Karachi Foods
  notes (a call and a meeting), a Lahore Traders meeting and an Islamabad Mart email.

## 5. Live checks in the clients

Keep the Worker's log open as proof of what each client called:

```bash
npx wrangler tail learn-mcp-step-03 --format json
```

### claude.ai (Claude drives it with Playwright; the learner signs in)

1. **Avoid tool mix-ups**: in the chat box, under "+", then **Plugins**, then **Connectors**, turn
   the step 02 connector **off**, because it has the same tool names. Then add "Stockroom step 03"
   on the **Plugins** page: **Add**, **Add custom connector**, the live URL, **Continue**, the
   name, **Add**.
2. **Attach a note**: open the composer's "+" menu, then **Plugins**, then **Files**, which lists
   this connector's notes. Pick `Karachi Foods (call, …)` and ask "What did Ali ask for?". The
   answer must come from the attached text. The log shows `resources/list` (at connect) and
   `resources/read`.
3. **Run the prompt**: "+" then **Plugins** lists it as "Summarize this week's notes". On
   2026-12-03 it wasn't in the `/` menu.
   - Run it with no tag, then with the tag `meeting`.
   - The log shows `prompts/get`, then `tools/call` for `list_notes`.
   - The summary covers this week's notes, and with the tag only the meeting notes.
4. **Screenshots**: save `claude.png` showing the attached note, and `claude-prompt.png` showing
   the prompt runs, with private details cropped.
5. **If Claude shows no resources or prompts**: record that in NOTES.md with the date, and use the
   Inspector fallback (section 6).
6. **Restore**: put the connector toggles back as they were.

### Claude Desktop (the learner, by hand)

Desktop shares the account's connectors. Open the same "+" menu in a new chat, try one attach and
one prompt run, and record what Desktop shows.

### ChatGPT (Claude drives it with Playwright)

1. Go to Plugins, then Add, then **Add custom MCP server**. Use "Stockroom step 03", the live URL,
   and No authentication.
2. In a chat, pick the plugin with `@`. Check the "+" and `@` menus for notes to attach or a
   prompt to run.
3. Run one notes request, such as "What notes do I have for Karachi Foods?". The log shows the
   `openai-mcp` client calling `list_notes`.
4. Save `chatgpt.png`. Record in NOTES.md what ChatGPT shows for resources and prompts, with the
   date.

## 6. Inspector fallback screenshots

If a client shows no resources or prompts, run:

```bash
npx -y @modelcontextprotocol/inspector@2.17.0     # opens the Inspector's web UI
```

1. Connect with Streamable HTTP to the live `/mcp`.
2. In **Resources**, list the notes and read one. Save `inspector-resources.png`.
3. In **Prompts**, get `summarize_notes` with `tag=meeting`. Save `inspector-prompt.png`.

Keep these files beside `claude.png` and `chatgpt.png`.
