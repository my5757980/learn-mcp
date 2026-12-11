# Contract: the sales report Workflow, as step 14 changes it

**Date**: 2026-12-10 | Step 13's contract: `specs/step-13-cloudflare-workflows/contracts/sales-report-workflow.md`.

Name `learn-mcp-step-14-sales-report`, binding `SALES_REPORT`, class `SalesReportWorkflow`, in the
Worker that serves `/mcp`. Started only by `generate_sales_report` and `start_sales_report`, with the
params in data-model.md: the envelope, the run ID and the **period** (instead of the year). The params
check and the instance ID check stay as in step 13.

## The steps

Every step keeps step 13's retries (four tries, 10, 20 and 40 seconds apart, at most 2 minutes each)
and its log line (company, request and run first; never an email or a figure).

| # | Step | What it does | Safe to run again because |
| --- | --- | --- | --- |
| 1 | `start run` | finds the run `building`; counts the period's orders; saves `orders_to_read` and `pages_total`. Over 100,000 orders: fails at once with "too many orders" | it reads, then writes the same values |
| 2 | `ask for confirmation` (only for more than 12 months) | `building → awaiting_confirmation`, with `asked_at`, `answer_by` (24 hours) and the step "waiting for the answer of the person who started it" | conditional on `building` |
| 3 | `wait for answer` | `step.waitForEvent`, type `report-confirmation`: 24 hours, then what is left of the window | — |
| 4a | `take answer` (woken) | locks the run; with no answer recorded, goes back to step 3; otherwise reads from D1 whether the starter is still a member, under the lock, then `building` (confirmed) or `cancelled` (declined, or no longer a member) | conditional on `awaiting_confirmation` |
| 4b | `end wait` (timed out) | locks the run; an answer recorded but never woken for is taken as in 4a; otherwise `cancelled`: "no answer in time", or "the person who started it is no longer a member" | conditional on `awaiting_confirmation` |
| 5 | `read orders page <n>` | as step 13, for the period's dates; saves `pages_read` and the step "reading orders, page n of N" | conditional on `building` |
| 6 | `compute totals` | pure: one month line per month of the period, in order | pure |
| 7 | `save report` | as step 13: the report, its lines and `waiting`, 7 days to approve | conditional on `building` |
| 8 | `wait for approval`, `publish report`, `record expiry` | unchanged from step 13 | unchanged |
| — | `record failure` | `building` or `awaiting_confirmation → failed`, with the reason | conditional on those two states |

## A run that is cancelled meanwhile

Cancelling terminates the instance (research R11). If the terminate didn't happen, the next step that
writes finds the run no longer in the state it expects: it writes nothing, and the job ends with the
run's state (`cancelled`) as its output. `save report` is conditional on `building`, so no report is
saved for a cancelled run in any order of events.

## Outputs

As step 13: `{ runId, state }`, never report figures. `state` may now also be `cancelled`. A job that
ends with `cancelled` completes normally; a step that fails for good still records the failure and
leaves the instance errored.

## What each step trusts

- The company and the person come only from the params' envelope; every query goes through the
  step 7 tenant router for that company.
- The answer comes only from the run's record, never from the event's payload.
- The starter's membership is read from D1 under the run's lock, right before the write that acts on
  the answer, both when woken and when the wait ends (FR-016).
