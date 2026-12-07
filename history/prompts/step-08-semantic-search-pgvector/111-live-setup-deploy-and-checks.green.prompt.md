---
id: 111
title: Live setup deploy and checks
stage: green
date: 2026-12-07
surface: agent
model: claude-opus-5-5
feature: step-08-semantic-search-pgvector
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["step-08", "deploy", "workers-ai", "live-checks", "hybrid-search"]
links:
  spec: specs/step-08-semantic-search-pgvector/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-08-semantic-search-pgvector/wrangler.jsonc
 - step-08-semantic-search-pgvector/scripts/workers-ai.ts
 - step-08-semantic-search-pgvector/scripts/embed.ts
 - step-08-semantic-search-pgvector/scripts/eval-retrieval.ts
 - step-08-semantic-search-pgvector/src/retrieval/search.ts
 - step-08-semantic-search-pgvector/src/retrieval/thresholds.ts
 - step-08-semantic-search-pgvector/src/tools/find-products.ts
 - step-08-semantic-search-pgvector/test/find-products.test.ts
 - step-08-semantic-search-pgvector/test/query-check.test.ts
 - step-08-semantic-search-pgvector/NOTES.md
 - step-08-semantic-search-pgvector/claude.png
 - step-08-semantic-search-pgvector/chatgpt.png
 - specs/step-08-semantic-search-pgvector/contracts/mcp-tools.md
 - specs/step-08-semantic-search-pgvector/contracts/scripts-and-ci.md
 - specs/step-08-semantic-search-pgvector/tasks.md
tests:
 - npm run eval:retrieval with bge-m3 on step-08-dev, threshold 0.55: 10 of 10 in the top three, 2 of 2 abstentions
 - test/find-products.test.ts (2 new, red then green): 6 passed
 - test/query-check.test.ts (search by code both ways): 68 passed
 - live, proved with wrangler tail: claude.ai (8 of 8 searches in 938 to 1,074 ms) and ChatGPT, a cited answer, an abstention and a product found by meaning in each
 - secret scan: clean
---

## Prompt

haaaa dal dooo ya bhii tum hii karoo naaa

(The learner's answer, typed after declining the question about the Workers AI token and the live
setup: yes to the D1 database, the Hyperdrive configurations, the KV namespace, the secret, the live
migrations, the deploy, the test sign-ups, the seed, Saffron's database and embed:live, and Claude
handles the Workers AI credential too.)

## Response snapshot

Used Wrangler's own sign-in (OAuth, `ai:write`) for the scripts when `WORKERS_AI_API_TOKEN` is unset,
read when a script runs and never printed, with the account taken from Cloudflare's accounts API when
the cache lacks it. Measured the question set with bge-m3 (10 of 10, 2 of 2 at 0.55), compared search
by words and by meaning for three product-code questions, and added code matching to find_products
because the set showed it helps (threshold 0.6 for products). Created the live resources, ran the
live migrations, deployed learn-mcp-step-08, signed up the made-up test accounts, seeded both
companies and embedded with bge-m3. Checked the tools live in claude.ai and ChatGPT, each call proved
with wrangler tail, and saved cropped screenshots. Recorded everything in NOTES.md and the contracts'
"Changed while building" notes.

## Outcome

- Impact: step 08 is live and checked in both clients; T046 to T052 done.
- Tests: the real-model question set passes; the new find_products and query-check tests pass.
- Files: see above.
- Next prompts: the end-of-step review (T053) and its fixes.
- Reflection: a measured comparison, not a guess, decided the hybrid search: three code questions
  found nothing by meaning and all three by words.

## Evaluation notes (flywheel)

- Failure modes observed: the copied placeholder Hyperdrive ID stopped `db:connector:live` halfway (rerun
  after setting the real ID); products kept their test vectors until `--all-products`; a strict-mode
  locator used up a one-time password page (restarted).
- Graders run and results (PASS/FAIL): real-model eval PASS; live checks PASS; secret scan PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
