# Specification Quality Checklist: Step 05 Relational Databases

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-05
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

- Validation passed on iteration 2. Iteration 1 found three requirements that no success criterion
  measured, all fixed in the spec:
  - The seed (FR-013): SC-001 now also checks that seeding twice changes nothing, and that a
    company ID in the wrong form is refused (6 of 6).
  - `describe_schema` (FR-015): SC-006 now checks that it lists every table, column and key.
  - No email addresses in answers (FR-023): SC-007 now checks that none appears (0 found).
- These names come from the README, so they are product requirements, not implementation choices:
  - Neon Postgres, its branches, and the branch name `step-05` (Stockroom's ask, prompt 2)
  - `staging.flat_sales`, `customers`, `categories`, `products`, `orders`, `order_items`,
    `org_id`, `unit_price`, and keys such as `(org_id, order_id)` (What you will build, prompts 4
    and 5)
  - `db/migrations/`, the Wrangler secret and `.dev.vars` (prompt 3)
  - `describe_schema`, `answer_business_question`, `compare_designs`, `monthly_revenue`,
    `top_products` and `readOnlyHint` (What you will build, prompt 6)
  - the Mermaid ER diagram, `claude.png` and `chatgpt.png` (prompt 5, Submission checklist)
- No clarification was asked. Each open choice has a default in Assumptions, which the learner can
  change before `/sp.plan`:
  - the sample data: a year to 30 November 2026, Pakistani cities, amounts in rupees, made-up
    names, and the planted problems
  - the ten named questions, and the six that `compare_designs` supports
  - conflicts in the flat data: the most recent order wins
  - the deployed server reads through a database account that can only read (an addition to the
    README, as defence in depth)
  - `list_company_members` stays, and customer emails never appear in answers
  - the test database (local Postgres or a throwaway branch) is chosen in the plan
- On 2026-12-05, `/sp.plan` changed no requirement. It settled three assumptions, and the
  checklist still passes:
  - the sample sheet also has a category code (research R7)
  - the tests use a throwaway local Postgres server (R6)
  - the Neon project and branches now exist (R1)
- Step 05 is not a milestone, so it has no defence video (SUBMITTING.md).
- The practice questions are the learner's alone, answered without AI. The spec only leaves an
  empty heading for the learner's answers.
- The constitution's main-branch workflow applies: no feature branch, and the feature-creation
  script (which switches branches) was not run. The feature folder is
  `specs/step-05-relational-databases/`, resolved with
  `SPECIFY_FEATURE=step-05-relational-databases`.
