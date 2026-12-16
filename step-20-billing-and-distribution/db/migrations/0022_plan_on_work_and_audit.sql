-- 0022_plan_on_work_and_audit.sql: what usage limits need from the tables that were already there (step
-- 20; specs/step-20-billing-and-distribution/plan.md, decisions 2 and 10).
--
-- 1. A report and an import keep the plan the company was on when they started. Both run long after
--    the request that started them, and the company may have cancelled meanwhile. Each run-time check
--    reads the company's plan again and stops the work if it ranks lower than this one
--    (src/billing/run-time-plan.ts). Work that was already there counts as started on the free plan,
--    which nothing ranks below, so it goes on as before.
-- 2. The audit log gets one more way a call can end, limit_reached, and the credits the call used, so a
--    company's month can be explained call by call.
--
-- Both keep the previous release working: the new columns have defaults, and no outcome is taken away.

ALTER TABLE public.imports
  ADD COLUMN plan_id text NOT NULL DEFAULT 'free' REFERENCES public.plans (plan_id);

ALTER TABLE public.sales_reports
  ADD COLUMN plan_id text NOT NULL DEFAULT 'free' REFERENCES public.plans (plan_id);

ALTER TABLE public.audit_log
  DROP CONSTRAINT audit_log_outcome_check,
  ADD CONSTRAINT audit_log_outcome_check CHECK (
    outcome IN ('ok', 'error', 'input_required', 'rate_limited', 'limit_reached', 'insufficient_scope', 'failed')
  ),
  -- What the call used of the company's month: 0 for a free tool, and for a call that didn't do its work.
  ADD COLUMN credits integer NOT NULL DEFAULT 0 CHECK (credits >= 0);

COMMENT ON TABLE public.audit_log IS
  'One row per tool call in the company: who called (their ID), the tool, how it ended, how long it took, the credits it used, when, and the request. Never the arguments, the results, an email or a name. Rows are only ever added.';
