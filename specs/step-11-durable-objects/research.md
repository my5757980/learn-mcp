# Research: Step 11 Per-User State with Durable Objects

Each item gives the decision, why, and what else was considered. The facts were checked on
2026-12-08 in Cloudflare's Durable Objects, Hyperdrive and Vitest integration docs (through
Context7), in the runtime types that `wrangler types` generated for step 10
(`worker-configuration.d.ts`), and in the learner's own accounts (names and counts only).

## R1. A SQLite-backed Durable Object class, exported from the Worker

- **Decision**: one class, `UserState`, extending `DurableObject` from `cloudflare:workers`, in
  `src/state/user-state.ts`. `src/index.ts` exports it beside the default handler. `wrangler.jsonc`
  binds it as `USER_STATE` and declares it in a first migration, `{ "tag": "v1",
  "new_sqlite_classes": ["UserState"] }`.
- **Why**: the Workers Free plan offers only SQLite-backed Durable Objects, and Cloudflare recommends
  them for every new class. A class declared in the same Worker keeps AGENTS.md's rule that Durable
  Objects are part of the MCP server, and the Vitest plugin can reach it (`runInDurableObject` needs
  objects of the `main` Worker).
- **Alternatives**: a key-value-backed class (paid plan only, legacy); a separate Worker for the class
  (another deploy, and the tests couldn't open it).

## R2. One object per person per company, by name, through one helper

- **Decision**: `userState(ctx, namespace = env.USER_STATE)` in `src/state/user-state-client.ts`
  returns `namespace.getByName(tenantObjectName(ctx))`, with step 7's helper, so the name is always
  `org:<orgId>:user:<userId>` from the verified context. No tool reads a name, an ID or a company from
  its input; the four new tools' inputs are strict objects, so such an argument is refused. A test
  passes a namespace of its own only to make the object unreachable (R7).
- **Why**: `getByName` is in the runtime types (`DurableObjectNamespace.getByName(name, options?)`)
  and does in one call what `idFromName` and `get` do. The same person in two companies gets two
  names, so two objects (the test the README asks for).
- **Alternatives**: `newUniqueId()` with a stored mapping (needs a lookup store, and a lost mapping
  loses the draft); the user ID alone (two companies would share one draft and one limit, a
  cross-tenant leak); a name from tool input (forbidden by the constitution).

## R3. Calls go through RPC methods

- **Decision**: the Worker calls methods on the stub (`stub.takeWriteSlot()`, `stub.addToDraft(...)`,
  and so on), each taking and returning plain, structured-clone values.
- **Why**: RPC is the documented way to talk to an object (compatibility dates from 2024-04-03), it is
  typed end to end through `DurableObjectNamespace<UserState>`, and it needs no URL routing inside the
  object.
- **Alternatives**: `stub.fetch()` with a small router inside the object (more code, no types).

## R4. Storage: the synchronous KV API, three keys

- **Decision**: the object keeps three values with `ctx.storage.kv` (`SyncKvStorage` in the types):
  `draft`, `sending` and `recent_writes` (data-model.md). Every method's storage work is synchronous,
  with no `await` between reading and writing.
- **Why**: on a SQLite-backed object each KV method runs in its own implicit transaction, and a method
  body with no `await` can't be interleaved with another request (input gates). So "read the times,
  decide, write the times" is atomic per person without a lock, and 25 simultaneous calls are counted
  one after another. Two small values don't need tables.
- **Alternatives**: the SQL API (`ctx.storage.sql`, tables for drafts and times: more to explain for
  three values); the asynchronous KV API (also safe, because storage operations keep the input gate
  closed, but the synchronous form makes the atomicity visible in the code); `blockConcurrencyWhile`
  around each call (needed only if the method awaited something else).

## R5. The limit: a rolling 60-second window

- **Decision**: a pure function `takeSlot(times, now)` in `src/state/limit.ts`. It drops times
  older than 60 seconds; with 20 left it refuses, with `retryAfterSeconds = ceil((oldest + 60,000 −
  now) / 1,000)`, at least 1; otherwise it appends `now` and accepts. `recent_writes` never holds more
  than 20 times.
- **Why**: it is exact for "at most 20 in any 60 seconds" (FR-015, SC-003), and the wait it gives is
  the true time until the oldest change leaves the window, so a call made after that wait is accepted
  (scenario 2 of User Story 4).
- **Alternatives**:
  - a fixed window per clock minute (allows 40 changes across the turn of a minute);
  - a token bucket of 20 refilling one every 3 seconds (smooth, but lets 40 through in a minute after
    a full burst, which breaks "any 60 seconds");
  - Cloudflare's rate-limiting binding (counts per location and approximately; its docs say it can't
    give an exact per-user limit; compared in NOTES.md);
  - a counter row in Postgres with a lock (database load on every write, the thing the limit protects).

## R6. Where the limit is checked

- **Decision**: the first statement of each write tool's handler is `const refused = await
  refuseOverLimit(ctx, NAME); if (refused) return refused;`, from `src/tools/write-limit.ts` (the
  tool's name goes in the log line when the object can't be reached). That covers the three draft
  tools that change something and the six step 10 write tools (spec, Assumptions). A test lists every
  tool from `tools/list` and checks that each tool whose annotations say it isn't read-only is
  limited, and each read-only tool isn't, so a write tool added later can't miss the check.
- **Why**: one visible line per tool is easy to read and to defend. The SDK checks the input against
  the schema before the handler runs, so malformed calls never reach the limit (spec, edge cases),
  and the limit comes before the role check, so a member hammering an admin tool is counted too.
- **Alternatives**: wrapping `server.registerTool` to add the check for every non-read-only tool
  (nothing to forget, but hidden behaviour a learner can't see in the tool file); checking in the
  `/mcp` guard by parsing JSON-RPC (bypasses the SDK, and counts malformed calls).

## R7. The limit fails closed

- **Decision**: if the object can't be reached (the call throws), `refuseOverLimit` returns a
  recoverable error: "Your change limit couldn't be checked just now, so nothing was changed. Try
  again in a few seconds. (ref …)", and logs the cause with the request's reference, as other
  unexpected errors do.
- **Why**: the limit must be exact (spec, Assumptions); running writes without it would let a script
  through exactly when something is wrong. Reading never needs the object, so it keeps working.
- **Alternatives**: fail open (unlimited writes during an outage).

## R8. The draft's rules live in one pure module

- **Decision**: `src/state/draft.ts` holds the draft type and pure functions: `addToDraft(draft,
  change)` and `clearFromDraft(draft, codes?)`, each returning the new draft and what changed (old and
  new values). The object calls them inside its methods, under the same storage rules as R4. The
  rules (20 lines, each product once, quantities from 1 to 1,000, the code pattern) come from
  `src/shared/order-rules.ts`, which `create_order` and the order form already share.
- **Why**: one place for the rules, testable without an object, and the same limits as the order the
  draft becomes. The object re-checks the 20-line limit itself, because two simultaneous adds could
  each pass a check made outside it.
- **Alternatives**: rules inside the class (harder to test); rules only in the tools' schemas (can't
  see the draft that is already there).

## R9. Checking the customer and products, and showing names and prices

- **Decision**: `add_to_draft` checks the customer and the new product codes with one read
  transaction in the caller's company (the same `FIND_CUSTOMER` and a product query that also
  returns names and catalog prices), before it asks the object to change the draft. `view_draft`,
  and the answers of the other draft tools, read the names and current prices of every line with one
  read transaction (`describeDraft`). The draft itself stores only codes, quantities and the customer
  number.
- **Why**: the person learns at once that P-99 isn't in the catalog, not at the end; and prices stay
  the catalog's, as `create_order` takes them when the order is saved (spec, Assumptions). A product
  removed from the catalog after it was added shows as "no longer in the catalog", and
  `submit_draft` then gets `create_order`'s own refusal.
- **Alternatives**: no check until submitting (late, confusing refusals); copying names and prices
  into the draft (stale prices, and the draft would hold company data the business database owns).

## R10. Sending: a two-step send with a lock in the object

- **Decision**: `submit_draft` runs:
  1. `beginSend()` in the object: refuses an incomplete draft (naming what's missing), refuses while
     another send is under way (`sending` younger than 60 seconds), and treats an older `sending` as
     an interrupted send (it clears the mark and refuses once, telling the person to check
     `list_orders` first). Otherwise it stores `sending = { token, since }` and returns the draft and
     the token.
  2. `create_order`'s own steps, in one write transaction: the settings first, then `createOrder`
     (catalog prices, the next order number, the person from the token).
  3. On success, `finishSend(token)` clears the draft and the mark. On a definite failure (not
     found, database unreachable, tenant setup), `abortSend(token)` clears only the mark, and the
     draft stays. On an unknown outcome, `abortSend(token)` too, and the answer is `create_order`'s
     "may or may not have been saved; check list_orders before trying again", plus "the draft is
     kept".
  While `sending` is set, `addToDraft` and `clearFromDraft` refuse ("the draft is being sent right
  now"), so a change can't be lost when the draft is cleared.
- **The mark's 60 seconds must outlast any save** (checked while building): the database's own
  limits (10 s to connect, 8 s for each of the save's nine statements) add up to more than 60 s, so
  the save checks the time just before COMMIT and rolls back if 40 seconds have passed since the send
  began (`COMMIT_WITHIN_MS`), answering "not saved; the draft is kept". That leaves 20 s for the
  COMMIT itself (8 s at most) and `finishSend`. `finishSend` clears only while its own mark lasts, and
  an older mark (an interrupted send) no longer blocks changes; it only makes the next `beginSend`
  warn. So a late answer can never wipe a change the person made after the mark ran out.
- **Why**: one object handles one call at a time, so two simultaneous submits can't both pass step 1
  (FR-012, SC-006). The draft is cleared only after the order is saved (FR-011). A send interrupted
  between saving and clearing (the Worker stopped) can't leave the draft locked forever, and the
  next submit is warned before it could record a second order.
- **Alternatives**:
  - the object saving the order itself (the object would need the database bindings and the tenant
    module, mixing per-person state with business writes);
  - an idempotency key stored with each order (a migration on `orders` in both tenant databases, and
    a change to `create_order`; worth it when retries are automatic, as in step 12's queues, and
    recorded here as the way to go further);
  - clearing the draft first and restoring it on failure (a crash in between loses the draft).

## R11. Clean-up uses the object's one alarm

- **Decision**: an object has one alarm, set to the next moment something it stores goes stale:
  - the newest change time plus 60 seconds, when all its change times will be old;
  - the draft's `updated_at` plus 24 hours.

  Every method that changes storage ends with `scheduleWake()`, which sets the alarm to the earlier
  of the two, or deletes it when nothing is stored. `alarm()` drops change times older than 60
  seconds, deletes a draft that is 24 hours old (unless a send began less than 60 seconds ago; it
  then waits for that send), and calls `scheduleWake()` again.
- **Why**:
  - alarms wake an object that has no requests, so a forgotten draft goes away by itself (FR-020);
  - viewing writes nothing, so it doesn't move the alarm and isn't a change (spec, Assumptions);
  - an idle object ends up storing nothing, which is what FR-021 is for (plan, Spec Amendments);
  - `alarm()` checks the stored times again, so an early or retried alarm is harmless.
- **Alternatives**:
  - an alarm only for the draft (the change times of a person who never makes a draft would stay
    stored for ever);
  - an alarm for each change time (one wake-up per change instead of one per burst);
  - clearing stale drafts when the person next calls (the draft would stay stored for ever if they
    never come back);
  - a scheduled job over all objects (a Worker can't list objects, and it would need a service
    identity).

## R12. Testing objects in the Workers runtime

- **Decision**:
  - the pure modules (`limit.ts`, `draft.ts`) get unit tests;
  - the object gets tests through `env.USER_STATE.getByName(...)` and RPC, with `runInDurableObject`
    to seed stored times or an old `updated_at`, and `runDurableObjectAlarm` to run the alarm now;
  - the tools get tests through the MCP client helpers, as made-up people of both tiers
    (`personIn`, `newSharedCompany`, `newDedicatedCompany`);
  - simultaneous calls are 25 `tools/call` requests sent with `Promise.all` through the handler.
  Each test uses its own made-up company or person, so objects never carry over; the plugin also
  isolates storage per test file.
- **Why**: these are the plugin's documented helpers (`cloudflare:test`), and they test time without
  waiting a minute or a day: a test stores 20 times from 59 seconds ago and expects a wait of 1
  second, or from 61 seconds ago and expects the call to pass.
- **Alternatives**: fake timers (they don't move the object's clock); a clock passed in by the Worker
  (the object should keep its own time).

## R13. What the dashboard and the docs say an object does when idle

- **Decision**: NOTES.md explains, from the docs (checked again when NOTES.md is written): an object
  with no requests is evicted from memory after a short idle time; its storage stays; a request or an
  alarm brings it back with the same storage; and step 11's alarm leaves an idle object with nothing
  stored (R11). It also says where the objects appear in the Cloudflare dashboard (checked
  live, with the date) and when an object is the wrong choice (shared or relational data, queries
  across people, analytics, large data: those belong in Neon).
- **Why**: README prompts 2, 6 and 7 ask for these explanations, and the spec's FR-026 lists them.

## R14. The learner's accounts are at their free limits

- **Facts** (2026-12-08, names and counts only):
  - Neon: 10 of 10 branches (`main`, `dev`, `step-05` to `step-10`, `step-07-dev`, `step-08-dev`).
  - Hyperdrive: 9 of the Free plan's 10 configurations (step 06's, and two each for steps 07 to 10).
  - D1: 7 of 10 databases.
- **Decision**: step 11 needs one branch and two configurations, so before the live setup the learner
  chooses, in one question:
  - for Neon, which branch goes. The plan suggests `step-07-dev`, a development branch no live
    server uses (checked against the configurations before deleting). The costs guide asks learners
    to delete branches themselves; Claude does it only if the learner asks, as in step 10.
  - for Hyperdrive, either removing step 06's configuration (step 06's live server can then no
    longer reach its database; its code, tag, notes and screenshots stay in the fork, and the form
    asks only for the last step's URL) or moving to the Workers Paid plan (100 configurations).
- **Why**: AGENTS.md gives each step its own branch and configurations, so neither limit can be
  avoided by sharing step 10's. The bootcamp's costs guide covers the branch and D1 limits but not
  this Hyperdrive one, and the same choice comes back at every later step.
- **Alternatives**: sharing step 10's branch and configurations (step 11's orders would change step
  10's data, breaking SC-008).
- **Changed while building** (2026-12-09):
  - The learner left the choice to Claude, within the requirements.
  - Step 06's configuration stays: SUBMITTING.md keeps every step's server running until it is
    graded, and a server that can't be reached fails the step.
  - A paid plan is the learner's own choice.
  - So step 11 uses a second free Cloudflare account, made with the dashboard's Create Account
    button under the same sign-in. Cloudflare allows this from the user's seventh day: 2026-12-10,
    07:30 UTC.
  - On Neon, `step-07-dev` has a child branch, so `step-08-dev` was deleted instead. It has no
    children, no configuration points at it, and only step 08's git-ignored `.env` named it.
