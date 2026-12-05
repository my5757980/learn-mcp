# Specification Quality Checklist: Step 04 Auth

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-04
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

- Validation passed on iteration 2. Iteration 1 found two issues, both fixed in the spec:
  - FR-001 refuses six kinds of bad token, but SC-001 tested only five. SC-001 now also tests a
    token issued by another sign-in service (6 of 6).
  - FR-005's consent page showed only the app's name, which any app can copy. It now also shows
    the web address the app comes from.
- These names and numbers come from the README, so they are product requirements, not
  implementation choices:
  - the key layout `org:<orgId>:user:<userId>:note:<noteId>` (What you will build, prompt 6)
  - the tool `list_company_members` and the roles `member` and `admin` (What you will build)
  - client ID metadata documents, with dynamic client registration only as a fallback (prompt 4)
  - the redirect codes 301, 302, 303, 307 and 308, and 304 Not Modified (prompt 8)
  - ID-JAG and Enterprise-Managed Authorization (What you will learn, prompt 9)
  - step 03's `note://` addresses and `summarize_notes`, and the MCP Inspector
- No clarification was asked. Each open choice has a documented default in Assumptions, which the
  learner can change before `/sp.plan`:
  - people sign in with an email address and a password, without email verification (a known
    limit)
  - the optional single sign-on (prompt 9) is not built; the authorization-extensions write-up is
    included, because What you will learn lists it
  - there are no invitations; a second person joins a company only in seeded test data, or by a
    one-off command the learner approves
  - token lifetimes follow the sign-in library's defaults
  - live checks use test accounts with made-up email addresses
- The list-changed hint from step 03 must never reach another person or company (FR-014). The plan
  checks whether the hint can be aimed at one person, and drops it if not.
- The project defence is the learner's own (SUBMITTING.md section 10). Claude explains the code and
  shows where each point lives, but writes no script to read aloud.
- On 2026-12-04, `/sp.plan` added one assumption and changed no requirement. The checklist still
  passes. The assumption: passwords use a lighter standard method than the library's default, to
  fit the free plan's CPU limit, recorded as a known limit (research R10).
- The constitution's main-branch workflow applies: no feature branch, and the feature-creation
  script (which switches branches) was not run. The feature folder is `specs/step-04-auth/`,
  resolved with `SPECIFY_FEATURE=step-04-auth`.
