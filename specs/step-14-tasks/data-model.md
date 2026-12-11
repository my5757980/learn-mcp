# Data Model: Step 14 Long-Running Work with Tasks

**Date**: 2026-12-10 | **Plan**: [plan.md](plan.md) | **Research**: [research.md](research.md)

Step 14 adds no table. Migration `0018_report_tasks.sql` changes `sales_reports` (step 13's
migration 0017) so a run has a period, a question, progress and a cancellation, and keeps every rule
of 0017. Every tenant database gets it, as every migration since 0010. A task is not stored: it is a
view of one run (below).

## Table `sales_reports`: what 0018 changes

| Column | Type | Rule |
| --- | --- | --- |
| `report_year` | removed | replaced by the period; 0018 fills the period from it first |
| `period_start` | `date NOT NULL` | the first day of the period's first month, from 2000-01-01 |
| `period_end` | `date NOT NULL` | the first day of its last month; not before `period_start`; at most 24 months in all |
| `state` | `text NOT NULL` | adds `awaiting_confirmation` and `cancelled` to step 13's seven states |
| `orders_to_read` | `integer` | the period's orders, counted by `start run`; `>= 0`; the question states it |
| `pages_total` | `integer` | the pages `start run` expects (500 orders each, at least 1); `>= 1` |
| `pages_read` | `integer NOT NULL DEFAULT 0` | pages read so far; `>= 0` |
| `asked_at` | `timestamptz` | when the job asked the starter to confirm |
| `answer_by` | `timestamptz` | the end of the 24-hour answer window |
| `answer` | `text` | `confirmed` or `declined`, recorded by `tasks/update` |
| `answered_at` | `timestamptz` | when it was recorded |
| `cancelled_by` | `text` | the person who cancelled it, by ID; null when the job ended it |
| `cancel_reason` | `text` | 1 to 200 characters, no control character |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | set by every write; the task's `lastUpdatedAt` |

Every other column of 0017 stays as it is.

### New and changed constraints

- **Period**: both dates are the first of a month; `period_start >= '2000-01-01'`;
  `period_end >= period_start`; `period_end < period_start + interval '24 months'`.
- **State**: step 13's inline check (`sales_reports_state_check`) is replaced by one with nine states.
- **Ended** (`sales_reports_ended`, replaced): `ended_at` exactly in a final state, now including
  `cancelled`.
- **Cancelled**: a reason exactly when cancelled; `cancelled_by` only when cancelled.
- **Question**: `asked_at` and `answer_by` together, `answer_by > asked_at`; asked only for a period
  of more than 12 months (`period_end >= period_start + interval '12 months'`); a run
  `awaiting_confirmation` has been asked.
- **Answer**: `answer` and `answered_at` together, only after the question.
- **A long report is saved only after a confirmation**: `ready_at IS NULL OR period_end < period_start
  + interval '12 months' OR answer = 'confirmed'`. With step 13's "saved" rule, no report exists for
  a long run that was declined, unanswered or cancelled (SC-004).

### What 0018 does, in order

1. Adds `period_start` and `period_end`, fills them from `report_year` (January and December of
   that year) for any run already there, then makes them `NOT NULL` and adds the period check.
2. Drops `report_year`, with its check.
3. Replaces the state and ended checks, then adds the other new columns and checks.
4. Grants `UPDATE` on the new columns that change (below) and updates the table's comment.

## Row-level security and grants

Unchanged: forced row-level security with the `company_rows` policy, the owner's `TRUNCATE` revoked.
The connector role gains `UPDATE` on `orders_to_read`, `pages_total`, `pages_read`, `asked_at`,
`answer_by`, `answer`, `answered_at`, `cancelled_by`, `cancel_reason` and `updated_at`. It still may
never change `org_id`, `run_id`, the period, `created_by` or `request_id`, never delete a run, and
never change or delete a line. `sales_report_lines` is unchanged: one month line per month of the
period now, which its month check already allows.

## States

```text
building ──(more than 12 months, after counting)──► awaiting_confirmation
awaiting_confirmation ──(confirmed, starter still a member)──► building
awaiting_confirmation ──(declined | no answer in 24 h | starter removed | cancelled)──► cancelled
building ──(cancelled by the starter or an admin)──► cancelled
building ──(report saved)──► waiting ──► approved ──► published | refused      (step 13)
waiting ──(7 days)──► expired                                                  (step 13)
building | awaiting_confirmation ──(a step failed for good)──► failed
```

- Final: `published`, `refused`, `expired`, `failed`, `cancelled`.
- Each move is a conditional `UPDATE` from the state it leaves, and sets `updated_at`, so a step that
  runs twice changes nothing the second time, and two moves from the same state can't both happen.
- `take answer`, `end wait`, `publish report` and the approval claim lock the row
  (`SELECT … FOR UPDATE`) and read roles from D1 under the lock, right before they write.

## The run's params (not stored by the server)

```ts
{ envelope: { orgId, userId, requestId },   // step 7's tenant envelope; no role, no token
  runId: string,                            // UUID
  period: { start: "YYYY-MM", end: "YYYY-MM" } }
```

The instance ID is still `reportInstanceId(orgId, runId)` = `<orgId>-<runId>`, and it is the task's
handle.

## The events

| Type | Sent by | Payload | The job does |
| --- | --- | --- | --- |
| `report-confirmation` | `tasks/update`, after it records the answer | none relied on | `take answer`: reads the answer from the run, under its lock |
| `report-approval` | `approve_report` (step 13) | `{ approverId }` | `publish report`, as in step 13 |

## A task (a view of one run, never stored)

| Field | From |
| --- | --- |
| `taskId` | `<orgId>-<runId>` |
| `status`, `statusMessage` | the run's state, its step or reason, and the instance's status while in progress (research R7) |
| `createdAt`, `lastUpdatedAt` | `created_at`, `updated_at`, as ISO 8601 |
| `ttlMs`, `pollIntervalMs` | `null`, `5000` |
| `inputRequests` | `{ "confirm-period": … }` while `awaiting_confirmation` with no answer (research R9) |
| `result` | the saved report's `CallToolResult`, or the run's error with `isError: true` (research R12) |
| `error` | `{ code: -32603, message }` only for a job that stopped without recording why |

## Validation rules (from the spec)

- Period: whole months from 2000-01 to the current UTC month, at most 24 (FR-005).
- Asked only for more than 12 months, before any page is read; answered only by the starter; built
  only after a confirmation (FR-013 to FR-016).
- Cancelled only from `building` or `awaiting_confirmation`, by the starter or an admin (FR-017,
  FR-018).
- Every row carries `org_id` in its key and is reached only under its company (FR-019, FR-020).
