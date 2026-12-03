---
id: 015
title: Confirm who commits under hackathon rules
stage: misc
date: 2026-12-03
surface: agent
model: claude-opus-5-5
feature: step-01-hello-world
branch: main
user: Muhammad Yaseen
command: none
labels: ["handoff", "step-01", "git", "rules"]
links:
  spec: specs/step-01-hello-world/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - history/prompts/step-01-hello-world/015-confirm-commit-rule.misc.prompt.md
tests:
 - Secret scan of the 66 untracked files to be committed → no .dev.vars, .env, .wrangler or node_modules; the only hex and "Bearer" matches are Cloudflare's documentation examples and the content hash in the generated worker-configuration.d.ts
---

## Prompt

nahii ab agyy jo karnaaa haii ya tum bol rahayy huu commit push kaaa rules kayy mutabiq mujayy khud karnaa hacathone rule haiii likin agar tum karoo gayy to tum rule change karoo gay phir karoo gayyy mujayy phlay sab confirm karoo may kuch galat nahi chataaa jis sayy mayyy reject huu ya num kam ayaaaaa agar khud karna haii mujayy asan lafzoo may bataa doooo step may kar doo gaa agarr kuch maslaa change rules kayy kikllaf kuch nahii to tum kar denaa phlayy short may confirm karoo mujayyy

## Response snapshot

Confirmed from the rules:
- SUBMITTING.md:17 says "Claude never commits or pushes for you".
- SUBMITTING.md:65 says "Claude doesn't commit for you".
- The project constitution, Principle I, agrees.
- So the learner must commit, tag and push in GitHub Desktop. That is the zero-risk path.

Ran a secret scan on everything waiting to be committed. It came back clean, and the fork is already synced with upstream.

Gave six simple GitHub Desktop steps, following SUBMITTING.md section 5:
1. Choose the repository.
2. Look over the Changes tab.
3. Write the summary `step-01: hello world MCP server with greet and get_time`.
4. Click Commit to main.
5. In History, right-click the commit, choose Create Tag…, and name it `step-01-done`.
6. Click Push origin.

Also gave a one-line reminder: submit the form once, before the deadline.

## Outcome

- ✅ Impact: The learner knows the commit is theirs under the hackathon rules and has short steps to do it. Nothing risky is in the commit.
- 🧪 Tests: Secret scan PASS
- 📁 Files: this PHR
- 🔁 Next prompts: The learner commits, tags and pushes. Then step 02 starts with /sp.specify.
- 🧠 Reflection: The learner-facing SUBMITTING.md is the clearest authority for "who commits". Quoting it settled the question.

## Evaluation notes (flywheel)

- Failure modes observed: none
- Graders run and results (PASS/FAIL): secret scan PASS
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
