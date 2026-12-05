# Feature Specification: Step 04 Auth, Signed-In People, Companies and Roles

**Feature Branch**: `main` (no feature branch; constitution, Spec-Driven Workflow)
**Created**: 2026-12-04
**Status**: Draft
**Input**: User description: "Step 04 of the learn-mcp bootcamp: step-04-auth (adding authorization with Better Auth and D1, with companies (tenants) and roles through the organization plugin), as described in learn-mcp/step-04-auth/README.md, building on step 03's live notes server for the client Stockroom."
**Source**: `step-04-auth/README.md`. It covers Stockroom's ask, What you will learn, What you will build, the prompts, Testing targets and the Submission checklist.

## User Scenarios & Testing *(mandatory)*

Until now, anyone with the server's address could read and change every note. Stockroom sells to
companies, not individuals, so its ask is:
- each customer company's staff must sign in and see only their own notes
- admins need more rights than members
- bigger prospects ask whether their staff can sign in with their company accounts (single
  sign-on). That part is optional in this step (see Out of Scope).

In this step the server becomes a protected resource. A client that connects without a pass (a
**token**) is told where to sign in. The person signs in on the server's own page, and the client
then sends the token with every request. The token tells each tool **who** is calling and **for
which company**. Every person belongs to a company (a **tenant**) with a **role**, `member` or
`admin`, and a first sign-in creates a personal company. Step 03's tools, resources and prompt
stay, but each person now sees only their own notes.

### User Story 1 - Sign in from Claude and use only your own notes (Priority: P1)

A rep at a Stockroom customer adds the step 04 connector in claude.ai. Claude says the server
needs sign-in and opens the server's sign-in page. The rep creates an account with an email
address and a password (or signs in, if they have one). A consent page shows that Claude is asking
to reach their notes in their company, and they allow it. Back in Claude, they save a note and
list their notes. They see only notes they saved themselves. A colleague who signs in with their
own account sees none of them.

**Why this priority**: This is Stockroom's first ask and the core of the step. Without sign-in,
everyone on the internet shares one notebook. Every later step (business data, widgets, background
work) builds on knowing who is calling.

**Independent Test**:
1. Without signing in, send a request to the live `/mcp` address. It gets the unauthorized answer,
   which points to the sign-in information, and no data.
2. In claude.ai, add the connector, sign in as test account A, save "Called Ali at Karachi Foods,
   wants a price list on Friday" and list the notes. The note is there.
3. Sign in as test account B (in another client or the MCP Inspector) and list the notes. Account
   A's note is not there, and asking for it by its ID gets "not found".

**Acceptance Scenarios**:

1. **Given** a request without a token, or with an expired, malformed, altered or foreign one,
   **When** it reaches `/mcp`, **Then** the server answers with the standard unauthorized response,
   which says where to find its sign-in information, and returns no data.
2. **Given** a client follows that pointer, **When** it reads the discovery information, **Then**
   it learns which sign-in service protects the server and how that service registers apps, signs
   people in and issues tokens.
3. **Given** a person with no account, **When** they connect, **Then** they can create an account
   with an email address and a password, and their first sign-in creates one personal company in
   which they are the only member, as an admin.
4. **Given** a signed-in person, **When** the consent page appears, **Then** it names the app that
   is asking and the company it will reach, and no token is issued until they allow it. If they
   deny it, the app gets nothing.
5. **Given** a connected person, **When** they use the notes tools, the note resources or
   `summarize_notes`, **Then** they see and change only notes they saved in this company. Another
   person's note ID behaves exactly like an ID that doesn't exist.
6. **Given** the same person connects from claude.ai and later from Claude Desktop or ChatGPT, to
   the same company, **When** they list their notes, **Then** they see the same notes in each.

---

### User Story 2 - Companies and roles: admins see who is in their company (Priority: P2)

Every person belongs to a company with a role. An admin asks Claude "who is in my company?", and
the new `list_company_members` tool lists the company's members with their roles. A member who
asks the same gets a clear message that only admins can see the member list. A person who belongs
to more than one company chooses which one to connect when they sign in, and their notes in each
company stay separate.

**Why this priority**: This is Stockroom's second ask ("admins need more rights than members") and
the README's role check. The company and the role decide what every later step may show or do.

**Independent Test**: Automated, against the local server, with seeded test data: two companies
and three people. Company A has an admin and a member. Company B has one admin, who is also a
member of company A.
1. Company A's admin calls `list_company_members` and sees exactly company A's members and roles.
2. Company A's member calls it and gets the forbidden error, with no member data.
3. The member is made an admin, and their next call succeeds. They are made a member again, and
   their next call is refused. They are removed from the company, and their next request of any
   kind is refused.
4. The person in both companies connects to company A, then to company B, and sees a separate set
   of notes in each.

**Acceptance Scenarios**:

1. **Given** an admin, **When** they call `list_company_members`, **Then** they get the members of
   the company they connected to (name, email address, role and the date they joined), and no one
   from any other company.
2. **Given** a member, **When** they call it, **Then** they get a clear forbidden error that names
   the role needed (`admin`) and their own role (`member`). Nothing else is returned.
3. **Given** a person's role changed, or their membership was removed, **When** they make their
   next request, **Then** the server uses the new role, or refuses the request with a clear message
   if they no longer belong to the company. It takes effect without reconnecting.
4. **Given** a person who belongs to two companies, **When** they connect, **Then** the consent
   page lets them choose the company, and that choice decides whose data the connection reaches.
   No tool argument can change it. To use the other company, they disconnect and connect again.
5. **Given** any tool, resource or prompt, **When** its inputs are inspected, **Then** none of
   them accepts a company or user ID.

---

### User Story 3 - The same sign-in in ChatGPT (Priority: P3)

A rep who uses ChatGPT adds the step 04 server as a custom MCP server. ChatGPT identifies itself
to the server's sign-in service and opens the same sign-in page. After the rep allows access, the
notes tools work with the rep's own notes.

**Why this priority**: The rubric gives ChatGPT the same weight as Claude. ChatGPT registers in its
own way, with a client document it publishes, so it must be checked on its own, and on the deployed
server (README tip).

**Independent Test**: On the deployed server, add the server in ChatGPT with sign-in, sign in as
test account A and list the notes. The notes account A saved from Claude appear, and a note saved
in ChatGPT appears in Claude.

**Acceptance Scenarios**:

1. **Given** the deployed server, **When** ChatGPT connects, **Then** it registers with the sign-in
   service, and NOTES.md records which way it registered, and which way Claude did.
2. **Given** the rep has signed in, **When** they ask ChatGPT to save or list notes, **Then** the
   right notes tool runs, with the rep's own notes.
3. **Given** ChatGPT still shows only tools (as recorded in step 03), **When** the learner checks
   for resources and the prompt, **Then** NOTES.md records what ChatGPT shows today, and the tools
   remain the path there.

---

### User Story 4 - A security reviewer can trust the sign-in (Priority: P4)

Before the step is handed in, a reviewer (the learner, helped by a second AI) checks the sign-in
setup: how tokens are checked, where sign-in results may be sent, how secrets are kept, and what
other websites may do. Every finding is fixed, or explained in NOTES.md. NOTES.md also explains,
in the learner's words, what MCP's authorization extensions add, including Enterprise-Managed
Authorization, and how that differs from single sign-on.

**Why this priority**: Security and tenant isolation carry 2 of the 10 points, a cross-company leak
fails the step, and the README's prompt 8 asks for this review.

**Independent Test**:
1. Automated tests cover each kind of refused token and the return-address rule.
2. NOTES.md lists the review's findings and what was done about each.
3. If the server fetches apps' client documents with its own code, tests show that redirects are
   refused and that 304 Not Modified is let through.

**Acceptance Scenarios**:

1. **Given** a token issued for another server, **When** it is used at `/mcp`, **Then** it is
   refused.
2. **Given** an app asks for the sign-in result at an address it didn't register, **When** the
   sign-in finishes, **Then** the server refuses and sends nothing to that address.
3. **Given** the signing secret is missing in production, **When** someone tries to sign in,
   **Then** the server fails closed with a clear log line, and never uses a built-in default.
4. **Given** a page on another website, **When** it tries to submit the sign-in or consent form in
   a person's browser, **Then** the server refuses it.
5. **Given** the review is finished, **When** NOTES.md is read, **Then** it lists each finding with
   its fix, or the reason to keep it as it is.

---

### Edge Cases

- **A brand-new person**: their first sign-in creates exactly one personal company. Signing in
  again creates no second one. If the company can't be created, the person is told, and they don't
  end up with an account and no company.
- **A person removed from every company**: the consent page says they belong to no company, and no
  token is issued.
- **An expired token**: the client gets the unauthorized answer and renews the token, or asks the
  person to sign in again. No note is lost.
- **Membership removed while connected**: the next request is refused with a message that names the
  problem and suggests connecting again. No data is returned.
- **An admin made a member while connected**: their next call to `list_company_members` is
  refused.
- **Another person's note ID**, guessed or copied: get, delete and `note://<id>` give the same
  not-found answer as an unknown ID, so nobody can tell whether the ID exists.
- **Two people in the same company**: each sees only their own notes. An admin doesn't see
  members' notes either (README: "so each user sees only their own notes").
- **One person in two companies**: two separate sets of notes, one per company.
- **A wrong password, or an unknown email address**: one message that doesn't say which was wrong.
- **Many failed sign-ins in a row**: further attempts are slowed down or refused for a while.
- **Consent denied**: the app gets an access-denied answer, and nothing is granted or stored for
  it.
- **A tool call that names a company or user** (for example, the model adds an `orgId` argument):
  no tool has such an input, so it changes nothing. The verified token still decides.
- **The list-changed hint**: it never reaches a listener connected as another person or company.
  If it can't be aimed only at the same person, it isn't sent.
- **Note text, member names or email addresses that try to give orders**: they stay plain data, as
  in steps 02 and 03.
- **ChatGPT against the local server**: its client document can come back as a bot-check page. This
  is expected (README tip), so ChatGPT is tested on the deployed server.
- **The hosting account already has 10 sign-in databases** (the free plan's limit): stop and show
  the options in `docs/costs-and-cleanup.md` (AGENTS.md, Copying a step).

## Requirements *(mandatory)*

### Functional Requirements

**Access and sign-in**

- **FR-001**: Every request to the MCP address MUST carry a valid token, issued by this step's own
  sign-in service for this server. A request without one MUST get the standard unauthorized
  response, which points the client to the server's sign-in information, and MUST get no data.
  "Without one" covers a token that is missing, expired, malformed, altered, issued for another
  server or issued by another service.
- **FR-002**: The server MUST publish the discovery information that MCP clients look for after
  that response, at the standard addresses: which sign-in service protects this server, and how
  that service registers apps, signs people in and issues tokens.
- **FR-003**: Apps MUST be able to register with the sign-in service through a client ID metadata
  document, a description the app publishes at a URL, which the 2026-07-28 MCP spec prefers.
  Dynamic client registration MUST stay available only as the fallback the spec still allows for
  older apps. NOTES.md MUST record which way Claude and ChatGPT used.
- **FR-004**: A person MUST be able to sign in on a page the server serves, with an email address
  and a password, and to create an account there the first time. A wrong email address or password
  MUST get one message that doesn't say which was wrong.
- **FR-005**: Before any token is issued, the person MUST see a consent page that names the app
  asking, shows the web address it comes from (a name alone can be copied), and names the company
  it will reach. The person MUST allow it. Denying MUST grant nothing.
  - A person in more than one company MUST choose the company on this page.
  - A person in one company sees it named, with no choice to make.
- **FR-006**: The server MUST send the sign-in result only to a return address that the app
  registered, compared exactly. Any other address MUST be refused.
- **FR-007**: A person's first sign-in MUST create exactly one personal company, with that person
  as its only member and an admin. Later sign-ins MUST NOT create another. A person MUST NOT end up
  with an account and no company.

**Identity in every request**

- **FR-008**: For every MCP request, the server MUST take the person and the company only from the
  verified token. On that same request, it MUST look up the person's current membership and role
  in that company in the sign-in database. If the membership or the company is gone, the request
  MUST be refused with a clear message that suggests connecting again, and no data returned.
- **FR-009**: No tool, resource or prompt MAY take a company or user ID as input. Tools get the
  person, the company and the role from the server, never from the model.
- **FR-010**: The roles MUST be exactly `member` and `admin`.

**Notes per person**

- **FR-011**: Every stored note MUST be kept under a key that starts with its company and its
  owner: `org:<orgId>:user:<userId>:note:<noteId>`. Listing MUST read only the caller's own
  prefix.
- **FR-012**: Each person MUST see and change only their own notes, in the company of the current
  connection, through every path: the notes tools, the `note://` resources, and the notes that
  `summarize_notes` leads the model to gather.
  - Admins MUST NOT see members' notes.
  - A note ID that belongs to someone else MUST behave exactly like an ID that doesn't exist, with
    the same message.
- **FR-013**: Step 03's tools, resources and prompt MUST otherwise keep their names, inputs,
  outputs and messages, apart from the server's new name. Changes are limited to the sign-in, the
  per-person scope and wording that mentions them.
- **FR-014**: The resources-list-changed hint MUST NOT reach a listener connected as another person
  or company. If the server can't send it only to the same person's listeners, it MUST stop
  sending it and stop telling clients that the list can change. Clients then see changes the next
  time they list.

**Roles**

- **FR-015**: A new read-only tool, `list_company_members`, MUST list the members of the caller's
  current company: name, email address, role and the date they joined, oldest first. It returns at
  most 50 members per call, with a way to get the rest.
- **FR-016**: Only an admin MAY call `list_company_members`. A member MUST get a clear forbidden
  error that names the role needed and their own role, with no member data. Because the role is
  looked up on each request (FR-008), a promotion, a demotion or a removal takes effect on the next
  call.

**Security**

- **FR-017**: The signing secret, and any other secret, MUST live only in the hosting account's
  secret store and in an untracked local file. The repository holds only an example file with
  placeholder values. In production, the server MUST refuse to sign anyone in without its secret
  (fail closed), and never fall back to a built-in default.
- **FR-018**: The sign-in and consent pages MUST accept form submissions only from the server's own
  pages. Browser access from other websites MUST be limited to what clients need: the discovery
  information and the MCP address.
- **FR-019**: If the server fetches apps' client documents with its own code, that code MUST refuse
  redirects (301, 302, 303, 307 and 308) and let 304 Not Modified through, with a test for each
  case. If the sign-in library fetches them, the security review MUST record how it treats
  redirects.
- **FR-020**: Repeated failed sign-ins SHOULD be limited. The count SHOULD be shared by every
  running copy of the server, not kept in one copy's memory.
- **FR-021**: Note text, account names, member names and email addresses MUST stay untrusted data,
  as in steps 02 and 03.

**Deployment and records**

- **FR-022**: The step MUST deploy as its own server, with its own notes storage and its own
  sign-in database, separate from step 03's. Steps 01 to 03 MUST keep working at their live
  addresses, with step 03 still open without sign-in, as it was graded.
- **FR-023**: From the live server, a person MUST be able to add the connector, sign in, and save
  and list their own notes, in claude.ai and in ChatGPT.
  - Claude Desktop MUST be checked, and the result recorded.
  - `claude.png` and `chatgpt.png` MUST show signing in and using one's own notes, with nothing
    private in them.
- **FR-024**: NOTES.md MUST explain, in the learner's words where the README asks for it:
  - what was copied, renamed and created, and what the learner did by hand
  - the sign-in plan and the choices made
  - the commands that created the sign-in database
  - each sign-in setting, and why it is set
  - which way Claude and ChatGPT registered
  - the unauthorized response, and how the person, the company and the role reach the tools
  - the note key layout, and why it keeps people and companies apart
  - the admin tool, and the tests that prove isolation and the role check
  - the secrets, the deploy, and a checklist for connecting from claude.ai, Claude Desktop and
    ChatGPT
  - the security review's findings, and what was done about each
  - what MCP's authorization extensions add (client credentials for machines, and
    Enterprise-Managed Authorization), how Enterprise-Managed Authorization differs from single
    sign-on, what this server would need to accept an ID-JAG, and whether the sign-in library
    supports that today
- **FR-025**: NOTES.md MUST start with the step's live `/mcp` address, hold the link to the
  learner's recorded project defence, and end with the learner's three-line Reflection.

### Key Entities

- **Person (user)**: someone with an account:
  - an ID assigned by the sign-in service
  - a name
  - an email address
  - a password, never stored in readable form
- **Company (tenant)**: a customer company, with an ID, a name and a short handle. A personal
  company is created at a person's first sign-in and named after them.
- **Membership**: a person in a company, with a role (`member` or `admin`) and the date they
  joined. A person can belong to several companies.
- **Connected app (client)**: an app such as Claude or ChatGPT, registered with the sign-in
  service:
  - its ID: the URL of its client document, or an ID the service assigned
  - its name
  - its return addresses
- **Token**: a short-lived pass that the app sends with every request. It names the person, the
  company chosen when they connected, the server it is for, and when it expires. The app can renew
  it without asking the person again, until the person's access ends.
- **Consent**: a person's approval that an app may reach their notes in one company.
- **Note**: unchanged from step 03 (an ID, the account, the text, a kind, an optional follow-up
  date and the creation time). It is now owned by one person in one company, and its storage key
  says so.

## Success Criteria *(mandatory)*

**Done when**: from the live `/mcp` address, a request without a token gets the unauthorized
answer with the sign-in pointer. In claude.ai and in ChatGPT, a test account signs in and saves and
lists its own notes, and a second account sees none of them. Automated tests prove that an admin
can list the members, that a member is refused and that no one reaches another person's notes.
Steps 01 to 03 still answer, no secret is committed, and NOTES.md starts with the URL, explains the
setup, links the learner's defence and ends with the Reflection.

### Measurable Outcomes

- **SC-001**: In automated tests, all six kinds of bad request get the unauthorized answer with
  the sign-in pointer (6 of 6), and none returns any note data:
  - no token
  - an expired token
  - a malformed token
  - a token altered after it was issued
  - a token issued for another server
  - a token issued by another sign-in service

  The live address gives the same answer to a request without a token.
- **SC-002**: In automated tests with two companies and three people (company A has an admin and a
  member; company B's admin is also a member of company A), every attempt by one person to list,
  read (by tool or by resource) or delete another person's note fails or finds nothing: 0
  successes. Every owner's own calls succeed. The person in both companies sees two separate sets
  of notes.
- **SC-003**: In automated tests, `list_company_members` returns exactly the caller's company's
  members to an admin, and the forbidden error to a member, every time. After a promotion, a
  demotion and a removal, the very next call reflects the change (3 of 3).
- **SC-004**: In automated tests, a first sign-in creates exactly one personal company with the
  person as its admin, and a second sign-in creates none (1, then 0).
- **SC-005**: In automated tests, every stored note key (100%) starts with
  `org:<orgId>:user:<userId>:note:` for the caller's company and person.
- **SC-006**: A new person can go from adding the connector in claude.ai to the result of their
  first notes tool call in under 3 minutes, and the same in ChatGPT on the deployed server.
  `claude.png` and `chatgpt.png` show it.
- **SC-007**: Step 03's tool, resource and prompt tests still pass, changed only to sign in first
  and for the per-person wording.
- **SC-008**: In automated tests with three return addresses the app didn't register (another
  host, another path, and an added query), the sign-in result is never sent (0 of 3). Every
  finding of the security review is fixed or explained in NOTES.md (100%).
- **SC-009**: After step 04 is deployed, the live addresses of steps 01, 02 and 03 still answer.
- **SC-010**: When the step is tagged:
  - the repository holds no secret, only an example file of local values
  - the step folder has NOTES.md (the URL first, the defence link, the Reflection last),
    `claude.png` and `chatgpt.png`
  - NOTES.md answers every README prompt listed in FR-024

## Assumptions

- This feature is bootcamp Step 04, and its README is the source of scope (constitution,
  Principle II).
- **People sign in with an email address and a password**, on simple pages that the server serves
  itself. Social sign-in and magic links are not used: they need an outside app or an email
  service. Email addresses are not verified in this step, so nothing may grant access because of an
  email address alone (no invitations or account linking by email). NOTES.md records this as a
  known limit.
- **Passwords are protected with a lighter standard method than the sign-in library's default.**
  The free hosting plan allows about 10 ms of computing per request, which the default exceeds.
  NOTES.md records this trade-off as a known limit (added by `/sp.plan`, research R10).
- **There are two roles, `member` and `admin`**, as the README names them. The person whose first
  sign-in creates a personal company is its admin.
- **There are no invitations or member-management tools.** The README doesn't ask for them. A
  second person joins a company only in the tests' seeded data, or through a one-off command the
  learner approves, if a live check needs one.
- **The company comes from the connection.** The person chooses it on the consent page, and the
  token carries it. To use another company, they disconnect and connect again, because AGENTS.md
  rules out a switch-company tool.
- **Token lifetimes and renewal** follow the sign-in library's defaults, unless the plan finds a
  reason to change them. NOTES.md records them.
- **Live checks use test accounts with made-up email addresses**, not the learner's personal email,
  so nothing private reaches the sign-in database, NOTES.md or the screenshots. Their passwords
  never go into git, NOTES.md or screenshots. As in earlier steps, the learner signs in to their
  own Claude, ChatGPT and hosting accounts themselves.
- **ChatGPT is tested on the deployed server**, because the README warns that its client document
  can't be fetched from a local server.
- **The optional single sign-on (README prompt 9) is not built in this step.** It needs an outside
  identity-provider account, and it isn't in What you will build or the Submission checklist. The
  written part about MCP's authorization extensions and Enterprise-Managed Authorization is
  included, because What you will learn lists it. The learner can still choose to build single
  sign-on later.
- **The list-changed hint** from step 03 is aimed only at the same person, or dropped (FR-014).
  Clients still see changes when they list again.
- **Each step owns its storage** (AGENTS.md, Copying a step): a new notes storage and the step's
  first sign-in database, so step 03's notes don't carry over. Creating them, setting the secret
  and deploying change the learner's hosting account, so the learner approves each first. The free
  plan allows 10 sign-in databases, and this is the first.
- **The project defence is the learner's own.** Claude explains the code and shows where each of
  the four points in SUBMITTING.md section 10 lives, but writes no script to read aloud, because a
  script read aloud doesn't count. The learner records the defence and adds its link.
- Platform, language and libraries (the sign-in library with its MCP, client-document, token and
  organization plugins, and the sign-in database) are fixed by constitution Principle VI and the
  README, and decided in the plan, not in this spec.

## Dependencies

- Step 03's code, copied into `step-04-auth/` as the starting point (AGENTS.md, Copying a step).
- The learner's hosting account, with permission to create one notes storage, one sign-in database
  and one secret, and to deploy.
- The Claude and ChatGPT accounts from earlier steps. This step's server is added beside steps 01
  to 03.
- The MCP Inspector, for local checks with sign-in.
- The learner's own time to record the defence (screen and voice, up to five minutes), and a link
  to it that opens without signing in.

## Out of Scope

- **Not chosen:**
  - single sign-on with a company's identity provider (optional README prompt 9)
  - accepting Enterprise-Managed Authorization (an ID-JAG), which is only written up
  - invitations, adding or removing members through the server, and member-management tools
  - email verification, password reset, social sign-in and account deletion
  - scopes per tool and step-up authorization
  - a "who am I" tool
- **Never** (AGENTS.md): a switch-company tool, or any tool input that names a company or user.
- **Covered in later steps:**
  - business data on Neon (step 5) and row-level security (step 6)
  - the tenant module and the cross-tenant test suite (step 7)
  - security hardening, including confirmations before destructive actions (step 16)
