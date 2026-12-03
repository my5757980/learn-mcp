# Feature Specification: Step 01 Hello World, a Minimal Remote MCP Server

**Feature Branch**: `main` (no feature branch; constitution, Spec-Driven Workflow)
**Created**: 2026-12-03
**Status**: Draft
**Input**: User description: "/sp.specify" with no arguments, taken as bootcamp Step 01 (agreed as the first SDD step)
**Source**: `step-01-hello-world/README.md` (Stockroom's ask, What you will build, Testing targets, Submission checklist)

## User Scenarios & Testing *(mandatory)*

Stockroom, the client, wants proof that its customers' staff can reach a server of ours from
Claude and ChatGPT before it pays for anything bigger. A live server with two working tools is
that proof.

### User Story 1 - Greet a user from Claude (Priority: P1)

A staff member at one of Stockroom's customers opens Claude, where the server has been added as a
custom connector, and asks to be greeted by name. Claude calls the server's `greet` tool and
replies with a friendly greeting that contains the name exactly as typed.

**Why this priority**: Claude (claude.ai and Claude Desktop) is the primary test client, and a
greeting returned through the live server is the smallest proof that the whole loop works:
request, tool call, reply.

**Independent Test**: Add the live server address as a custom connector in Claude, start a new
chat, ask "Use the greet tool from my Stockroom step 01 connector to greet me. My name is Ayesha.",
and confirm that the `greet` tool was called and the reply contains "Ayesha". The prompt names the
connector because claude.ai loads connector tools only when needed. In the live check on
2026-12-03, a bare "Please greet me, my name is Ayesha" was answered without the tool.

**Acceptance Scenarios**:

1. **Given** the server is connected in Claude, **When** the user asks to be greeted as "Ayesha",
   **Then** Claude calls `greet` and the reply contains "Ayesha".
2. **Given** the server is connected in Claude, **When** the user gives a name in another script
   (for example "یاسین"), **Then** the greeting returns that name unchanged.

---

### User Story 2 - Greet a user from ChatGPT (Priority: P2)

The same staff member uses ChatGPT, where the server has been added as a custom MCP server,
and asks to be greeted by name. ChatGPT calls `greet` and replies with the greeting.

**Why this priority**: The client must work in both assistants, and each client is worth points in
grading. ChatGPT comes second only because Claude is the primary test client.

**Independent Test**: Add the same live address in ChatGPT as a custom MCP server, call the
tool from a chat, and confirm that the reply contains the given name.

**Acceptance Scenarios**:

1. **Given** the server is added in ChatGPT, **When** the user asks to be greeted as "Bilal",
   **Then** ChatGPT calls `greet` and the reply contains "Bilal".

---

### User Story 3 - Ask for the current time, and the model picks the right tool (Priority: P3)

A user asks for the current time, optionally in a named time zone (for example "What time is it
in Karachi?"). The model chooses `get_time` instead of `greet` and replies with the current time
in that zone.

**Why this priority**: A second tool shows that the model chooses between tools from their names
and descriptions alone, which every later step depends on.

**Independent Test**: In a connected client, ask "What time is it in Asia/Karachi?" and confirm
that `get_time` (not `greet`) was called and that the time shown matches the real time in that
zone.

**Acceptance Scenarios**:

1. **Given** the server is connected, **When** the user asks the time in "Asia/Karachi",
   **Then** the model calls `get_time` and the answer is within one minute of the real time there.
2. **Given** the server is connected, **When** the user asks the time without naming a zone,
   **Then** `get_time` returns the current time in UTC and says that the zone is UTC.

---

### Edge Cases

- A missing or empty name returns a clear, recoverable error that says a name is required.
- A name longer than 100 characters returns a clear error that states the limit.
- A name in any script, or with emoji, is returned unchanged.
- An unknown time zone (for example "Mars/Olympus") returns a clear error that names the bad value
  and gives an example of a valid one ("Asia/Karachi").
- When no time zone is given, UTC is used, and the result says so.
- Twenty requests arriving at the same moment, each with a different name, never get each
  other's names.
- A request such as "say hi to Sara and tell me the time" may call both tools, and each call
  still works on its own.
- If an older step's connector is still turned on, the model may call the wrong server. Only this
  step's connector is turned on while testing.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The server MUST offer a `greet` tool and a `get_time` tool, and nothing else in this
  step.
- **FR-002**: `greet` MUST require a `name` of 1 to 100 characters and return a friendly greeting
  that contains the name exactly as given.
- **FR-003**: `get_time` MUST accept an optional IANA time zone name (for example
  "Asia/Karachi") and return the current time in that zone, both in ISO 8601 form and in a
  readable form, together with the zone used. Without a zone, it MUST use UTC.
- **FR-004**: Invalid input (a missing, empty or too-long name, or an unknown time zone) MUST
  return a clear, recoverable error that names the problem and how to fix it. It MUST NOT crash
  or return a generic failure.
- **FR-005**: Each tool MUST have a name and description clear enough for a model to pick the
  right tool from a plain request, and MUST declare that it only reads and changes nothing.
- **FR-006**: Each tool result MUST include a short readable summary and a machine-readable result.
- **FR-007**: The server MUST be reachable at a public HTTPS address ending in `/mcp`, hosted on
  the learner's own account, and MUST stay live until the step is graded.
- **FR-008**: The server MUST NOT require sign-in in this step.
- **FR-009**: The server MUST keep nothing in memory between requests. Twenty concurrent `greet`
  requests with twenty different names MUST each return their own name, proven by an automated
  test.
- **FR-010**: The server MUST be checked locally with an MCP inspection tool (listing both tools
  and calling each) before it is deployed.
- **FR-011**: The server MUST work as a custom connector in Claude (claude.ai or Claude Desktop)
  and as a custom MCP server in ChatGPT, through standard MCP behaviour only.
- **FR-012**: No secret may be committed. If the step uses any configuration value, only a
  placeholder example file is committed.
- **FR-013**: The step folder MUST contain a `NOTES.md` that:
  - starts with the live `/mcp` address
  - explains how to run, test and deploy the server
  - ends with the learner's three reflection lines, in their own words
- **FR-014**: The step folder MUST contain `claude.png` and `chatgpt.png` showing the model
  calling `greet` in each client, with private details cropped out.

## Success Criteria *(mandatory)*

**Done when**: `greet` and `get_time` work from the live `/mcp` address in both Claude and ChatGPT,
the 20-concurrent-requests test passes, and no secret is committed.

### Measurable Outcomes

- **SC-001**: In Claude, 3 out of 3 greeting prompts in fresh chats call `greet` and return the
  exact name given.
- **SC-002**: In ChatGPT, 3 out of 3 greeting prompts call `greet` and return the exact name given.
- **SC-003**: In 3 out of 3 time questions naming a zone, the model calls `get_time` rather than
  `greet`, and the time shown is within one minute of the real time in that zone.
- **SC-004**: Twenty simultaneous greetings with twenty different names produce twenty correct
  greetings, with no mix-ups.
- **SC-005**: After the server is added to a client, its two tools are listed within 5 seconds.
- **SC-006**: Every tested invalid input (empty name, too-long name, unknown zone) produces a
  message a non-technical user can act on: it names the problem and gives a valid example.
- **SC-007**: When the step is tagged, the repository holds no secret, and `NOTES.md`,
  `claude.png` and `chatgpt.png` are all present in the step folder.

## Assumptions

- This feature is bootcamp Step 01, and its README is the source of scope (constitution,
  Principle II).
- When `get_time` gets no zone, it uses UTC. The README leaves the default open, and UTC is the
  standard neutral choice.
- A name may be 1 to 100 characters. This is a tight but generous limit, in line with the
  constitution's rule on tight input schemas.
- The tools touch no data and carry no risk, so no sign-in is needed until step 4.
- The learner signs in to the hosting, Claude and ChatGPT accounts themselves. On Claude's Free
  plan only one custom connector is allowed, so the previous step's connector is removed first.
- Platform, language and libraries are fixed by constitution Principle VI and decided in the plan,
  not in this spec.
- Step 00, the readiness check, is not graded. It can be completed separately and does not block
  this step.

## Dependencies

- A hosting account in the learner's name, which the learner signs in to.
- A Claude account that can add custom connectors, and a ChatGPT account that can add a custom MCP
  server. ChatGPT support depends on the plan.

## Out of Scope

- Sign-in, companies and roles (step 4), stored data (step 2 onward), resources and prompts
  (step 3), interactive widgets (step 9), and any tool beyond `greet` and `get_time`.
