---
id: 112
title: Fix round 1 review findings
stage: green
date: 2026-12-07
surface: agent
model: claude-opus-5-5
feature: step-08-semantic-search-pgvector
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["step-08", "review", "tdd", "concurrency", "recovery"]
links:
  spec: specs/step-08-semantic-search-pgvector/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-08-semantic-search-pgvector/src/sales/schema-info.ts
 - step-08-semantic-search-pgvector/src/retrieval/store.ts
 - step-08-semantic-search-pgvector/src/retrieval/split.ts
 - step-08-semantic-search-pgvector/src/retrieval/embed.ts
 - step-08-semantic-search-pgvector/src/auth/page-routes.ts
 - step-08-semantic-search-pgvector/src/auth/invitation-page.ts
 - step-08-semantic-search-pgvector/scripts/embed.ts
 - step-08-semantic-search-pgvector/scripts/eval-retrieval.ts
 - step-08-semantic-search-pgvector/scripts/workers-ai.ts
 - step-08-semantic-search-pgvector/test/store.test.ts (new)
 - step-08-semantic-search-pgvector/test/split.test.ts
 - step-08-semantic-search-pgvector/test/embed.test.ts
 - step-08-semantic-search-pgvector/test/describe-schema.test.ts
 - step-08-semantic-search-pgvector/test/global-setup.ts
 - step-08-semantic-search-pgvector/test/contract.test.ts
 - step-08-semantic-search-pgvector/test/invitation-page.test.ts
 - step-08-semantic-search-pgvector/NOTES.md
 - specs/step-08-semantic-search-pgvector/contracts/mcp-tools.md
 - specs/step-08-semantic-search-pgvector/contracts/scripts-and-ci.md
 - specs/step-08-semantic-search-pgvector/research.md
 - specs/step-08-semantic-search-pgvector/tasks.md
 - specs/step-07-multi-tenancy/contracts/mcp-tools.md (restored)
 - specs/step-07-multi-tenancy/contracts/pages.md (restored)
tests:
 - red first, then green: test/store.test.ts, two new split tests, the zero-vector embed test, the describe-schema row counts
 - type check: clean
 - full suite, one file at a time: 53 files, 763 tests, passed
 - npm run eval:retrieval with bge-m3 through search_sales_policy's own query: 10 of 10, 2 of 2 (unchanged)
 - npm run embed with a made-up company: refused with exit 1 before loading anything
---

## Prompt

continue

(After the session restarted, with round 1 of the end-of-step review back: nine findings and no
cross-tenant leak.)

## Response snapshot

Checked each of the nine findings in the code, then fixed them, tests first where a test could show
the bug: describe_schema counts the policy tables; a replace writes the document row first, so a
second replace of the same document waits instead of failing on a duplicate key; the splitter joins
wrapped and indented lines and ignores a byte order mark; a vector of zeros is refused; the embed
script refuses an unknown company and embeds every product before writing; the eval uses the tool's
own query; a refused credential is named; the CI test server gets its own socket folder; stale
contract references point at step 07. While fixing the last one, found step 07's two contracts
zero-filled, in their commit too, and rebuilt them from the session record (the original writes plus
every recorded change, which match every earlier read). Wrote the changes into the contracts and the
review, grades and checklist status into NOTES.md.

## Outcome

- Impact: T053 done; T055's test run done; the redeploy and Codex (T054) wait for the learner's yes.
- Tests: 53 files, 763 tests passed; the real-model set unchanged.
- Files: see above.
- Next prompts: the learner's yes for the redeploy and the Codex review, then the Reflection and the
  hand-off.
- Reflection: a reviewer reading fresh found a race and silent data loss that every test missed,
  because no test tried two writers at once or a wrapped line.

## Evaluation notes (flywheel)

- Failure modes observed: the first full-suite pass listed only the top test folder and missed
  test/tenancy/ (caught by counting, then run); the shell turned "[\\/]" into "[\/]" in a heredoc,
  which hid Windows paths from a search script (rewritten with the file tool).
- Graders run and results (PASS/FAIL): type check PASS; suite PASS; real-model eval PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
