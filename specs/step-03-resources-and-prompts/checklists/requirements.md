# Specification Quality Checklist: Step 03 Resources and Prompts

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-03
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details (languages, frameworks, APIs)
- [x] Focused on user value and business needs
- [x] Written for non-technical stakeholders
- [x] All mandatory sections completed

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain
- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Success criteria are technology-agnostic (no implementation details)
- [x] All acceptance scenarios are defined
- [x] Edge cases are identified
- [x] Scope is clearly bounded
- [x] Dependencies and assumptions identified

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria
- [x] User scenarios cover primary flows
- [x] Feature meets measurable outcomes defined in Success Criteria
- [x] No implementation details leak into specification

## Notes

- Validation passed on iteration 2. Iteration 1 found five issues, all fixed in the spec:
  - FR-009 said "completions", a protocol term. It now says the server suggests values while the
    user types the tag.
  - SC-003 asked the live check to prove "no older note", which a fresh store can't show, because
    every note in it is new. The 7-day window is now checked by automated tests with a fixed
    clock, and the live run checks coverage and the tag.
  - FR-016 was reworded so it reads as a clear rule ("Secrets MUST NOT be committed").
  - The assumption about steps 11 and 15 used jargon ("per-key state"). It now says "shared,
    always-current state or an events system", checked against the roadmap (step 11 is Durable
    Objects, step 15 is Events).
  - The assumption that Claude shows resources and prompts was stated as fact. It is now an
    expectation that the plan checks against current docs, with the README's MCP Inspector
    fallback if no Claude client shows them.
- These names come from the README's "What you will build", so they are product requirements, not
  implementation choices:
  - the address pattern `note://{id}`
  - the prompt `summarize_notes`
  - its argument `tag`
  - the MCP Inspector, a README testing target
- One clarification was asked before writing, because notes have no tags. On 2026-12-03 the
  learner chose "tag = the note's kind" (call, meeting, email, visit or other). It is recorded in
  Assumptions.
- Each other open choice has a documented default in Assumptions:
  - "the week" means the last 7 days in UTC
  - a resource's content is the note's text only
  - the resource list pages at 50
  - the list-changed notification is best effort
- On 2026-12-03, `/sp.plan` amended the spec in three places. The checklist still passes.
  - FR-006 and SC-005: the SDK answers addresses that don't match `note://{id}` with its standard
    not-found error, which names the address but gives no "list again" hint. So that hint is
    required only for `note://` addresses.
  - User Story 1, scenario 4, was narrowed to note addresses to match.
  - The client-support assumption now records that no client's docs say either way, so the live
    checks decide.
- The constitution's main-branch workflow applies: no feature branch, and the feature-creation
  script (which switches branches) was not run. The feature folder is
  `specs/step-03-resources-and-prompts/`, resolved with
  `SPECIFY_FEATURE=step-03-resources-and-prompts`.
