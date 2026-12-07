---
id: 113
title: Codex review, fix and redeploy
stage: green
date: 2026-12-07
surface: agent
model: claude-opus-5-5
feature: step-08-semantic-search-pgvector
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["step-08", "review", "codex", "tdd", "deploy", "handoff"]
links:
  spec: specs/step-08-semantic-search-pgvector/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-08-semantic-search-pgvector/src/retrieval/search.ts
 - step-08-semantic-search-pgvector/scripts/eval-retrieval.ts
 - step-08-semantic-search-pgvector/test/search-boundary.test.ts (new)
 - step-08-semantic-search-pgvector/NOTES.md
 - specs/step-08-semantic-search-pgvector/contracts/mcp-tools.md
 - specs/step-08-semantic-search-pgvector/contracts/scripts-and-ci.md
 - specs/step-08-semantic-search-pgvector/tasks.md
tests:
 - red first, then green: test/search-boundary.test.ts (a rule at 0.5496 passed a threshold of 0.55, and rows 0.0008 apart came back in document or code order; the same for products)
 - type check: clean
 - every file that reaches the two changed queries, one at a time: 11 files, 198 tests, passed
 - npm run eval:retrieval with bge-m3, now with the threshold in the query: 10 of 10, 2 of 2 (unchanged)
 - EXPLAIN on step-08-dev, read-only, sequential scans off: both HNSW indexes still serve the new shape
 - deploy (version 4f5c709e-11a5-4b48-9c89-63e998f97ae8, startup 129 ms), then live search_sales_policy and describe_schema as the made-up Shared Admin: passed
 - hand-off scan of the 194 paths to commit: no secret, private detail or zero byte
---

## Prompt

Answers to the two questions asked:

- "Review ke fixes se server ka code badla hai. Live server par dobara deploy karoon?" = "Haan, deploy karo (Recommended)"
- "Doosri AI (Codex) se bhi review karwaun? Woh sirf parhti hai, koi file nahi badalti." = "Haan, Codex review (Recommended)"

Then, after the session restarted:

continue

## Response snapshot

Ran round 2 of the end-of-step review with Codex CLI (gpt-6-luna, high effort, read-only, in an
empty folder, with its tools turned off, on a checked bundle of 164 files without Claude's review).
Grades: correctness 8, security and tenant isolation 9, clarity 8, with two medium findings. Fixed
the first test first: both searches rounded the similarity before the threshold and the order, so
0.5496 passed 0.55 and close rows came back in document or code order; now the threshold and the
order use the exact distance and only the returned number is rounded, in the same nearest-first
shape the HNSW index serves (checked with EXPLAIN). The eval script now gives the query the
threshold too. Kept the CI paths as they are: no test reads the contracts, so a contract-only change
can't change a result, and the CI contract says so. Redeployed with both rounds' fixes and checked
two live calls. Recorded round 2, the grades after both rounds (9, 9, 9), the redeploy and the
checklist row in NOTES.md, and the changes in the contracts; T054, T055 and T057 done. Hand-off
checks: the fork has everything of its own, and is one bootcamp commit behind (a video link in the
step 09 and 19 READMEs); the secret scan is clean; both screenshots show only the chat.

## Outcome

- Impact: T054, T055 and T057 done; T056 waits for the learner's Reflection and T058 for who commits.
- Tests: 11 files and 198 tests after the fix, on top of the full suite after round 1 (now 54 files
  and 765 tests); the real-model set unchanged.
- Files: see above.
- Next prompts: the learner's three Reflection lines and who commits, tags step-08-done and pushes;
  then the defence video (a milestone) and step 04's open items.
- Reflection: rounding a number for display before comparing it changes answers at the edge, and a
  reviewer from another model family found what neither the tests nor round 1 did.

## Evaluation notes (flywheel)

- Failure modes observed: the first boundary test assumed product codes the seeded company doesn't
  have (read them from the database instead); Wrangler's sign-in expired again before the eval
  (refreshed with npx wrangler whoami); the hand-off scan's secret pattern crossed a line break and
  flagged an empty token line (fixed); the gh CLI isn't installed (used git fetch upstream).
- Graders run and results (PASS/FAIL): boundary test red then PASS; type check PASS; 11 files PASS;
  real-model eval PASS; deploy and live check PASS; secret scan PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
