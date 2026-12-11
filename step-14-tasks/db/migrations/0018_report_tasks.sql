-- 0018_report_tasks.sql: a report run becomes the record behind an MCP task (step 14;
-- specs/step-14-tasks/data-model.md, research R7 to R11).
--
-- generate_sales_report starts a run for a period of whole months instead of a year, and a client
-- reads, answers and cancels the run as a task. So a run gains its period, the orders it will read
-- and the pages read so far, the question a report of more than 12 months asks its starter first,
-- the answer, and a cancellation. A task is never stored: it is a view of one run.
--
-- Every rule of 0017 stays. Row-level security stays enabled and forced, with the same company_rows
-- policy. The connector role may change only the columns that move a run along, never org_id, the
-- run ID, its period, who started it or the request that started it.

-- 1. The period, filled from the year for any run already there (January to December of it), then
-- required. The owner bypasses the rules (on Neon, and as stockroom_owner in the tests), so every
-- company's runs get theirs.
ALTER TABLE public.sales_reports ADD COLUMN period_start date, ADD COLUMN period_end date;

UPDATE public.sales_reports SET period_start = make_date(report_year, 1, 1), period_end = make_date(report_year, 12, 1);

ALTER TABLE public.sales_reports
  ALTER COLUMN period_start SET NOT NULL,
  ALTER COLUMN period_end SET NOT NULL,
  -- Whole months: both dates are the first of a month, from January 2000, the end not before the
  -- start, and at most 24 months in all.
  ADD CONSTRAINT sales_reports_period CHECK (
    extract(day FROM period_start) = 1 AND extract(day FROM period_end) = 1
    AND period_start >= DATE '2000-01-01'
    AND period_end >= period_start
    AND period_end < period_start + interval '24 months'
  );

-- 2. The year goes, with its check.
ALTER TABLE public.sales_reports DROP COLUMN report_year;

-- 3. Two more states: awaiting_confirmation (a report of more than 12 months waits for its
-- starter's answer) and cancelled (a final state, like failed).
ALTER TABLE public.sales_reports
  DROP CONSTRAINT sales_reports_state_check,
  ADD CONSTRAINT sales_reports_state_check CHECK (
    state IN ('building', 'awaiting_confirmation', 'waiting', 'approved', 'published', 'refused', 'expired', 'failed', 'cancelled')
  ),
  DROP CONSTRAINT sales_reports_ended,
  -- An end time exactly in a final state, now cancelled too.
  ADD CONSTRAINT sales_reports_ended CHECK ((ended_at IS NOT NULL) = (state IN ('published', 'refused', 'expired', 'failed', 'cancelled')));

ALTER TABLE public.sales_reports
  -- The period's orders, counted by "start run", and the pages it expects: 500 orders each, at least
  -- one. The question states the orders.
  ADD COLUMN orders_to_read integer CHECK (orders_to_read >= 0),
  ADD COLUMN pages_total integer CHECK (pages_total >= 1),
  -- The pages read so far, for the task's progress.
  ADD COLUMN pages_read integer NOT NULL DEFAULT 0 CHECK (pages_read >= 0),
  -- When the job asked the starter to confirm, and the end of the 24-hour window to answer.
  ADD COLUMN asked_at timestamptz,
  ADD COLUMN answer_by timestamptz,
  -- The starter's answer, recorded by tasks/update, and when.
  ADD COLUMN answer text CHECK (answer IN ('confirmed', 'declined')),
  ADD COLUMN answered_at timestamptz,
  -- Who cancelled the run, by ID (null when the job ended it: declined, no answer in time, or the
  -- starter is no longer a member), and why, in words the task shows.
  ADD COLUMN cancelled_by text CHECK (cancelled_by ~ '^[A-Za-z0-9_-]{1,64}$'),
  ADD COLUMN cancel_reason text CHECK (char_length(cancel_reason) BETWEEN 1 AND 200 AND cancel_reason !~ '[[:cntrl:]]'),
  -- Set by every write: the task's lastUpdatedAt.
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.sales_reports
  -- A reason exactly when cancelled, and the person who cancelled only then.
  ADD CONSTRAINT sales_reports_cancelled CHECK (
    (cancel_reason IS NOT NULL) = (state = 'cancelled') AND (cancelled_by IS NULL OR state = 'cancelled')
  ),
  -- The question: asked with its window, the window after the asking, only for a period of more than
  -- 12 months, and always for a run that waits for the answer.
  ADD CONSTRAINT sales_reports_question CHECK (
    (asked_at IS NULL) = (answer_by IS NULL)
    AND (answer_by IS NULL OR answer_by > asked_at)
    AND (asked_at IS NULL OR period_end >= period_start + interval '12 months')
    AND (state <> 'awaiting_confirmation' OR asked_at IS NOT NULL)
  ),
  -- The answer with its time, and only after the question.
  ADD CONSTRAINT sales_reports_answer CHECK (
    (answer IS NULL) = (answered_at IS NULL) AND (answer IS NULL OR asked_at IS NOT NULL)
  ),
  -- A report of more than 12 months is saved only after its starter confirmed it. With 0017's
  -- "saved" rule, no report exists for a long run that was declined, unanswered or cancelled.
  -- IS NOT DISTINCT FROM, because a plain = gives NULL for a missing answer, and a check lets NULL
  -- through.
  ADD CONSTRAINT sales_reports_confirmed CHECK (
    ready_at IS NULL OR period_end < period_start + interval '12 months' OR answer IS NOT DISTINCT FROM 'confirmed'
  );

COMMENT ON TABLE public.sales_reports IS
  'Each sales report run, which an MCP task follows: who started it and when, its period of whole months, its state (building, awaiting confirmation, waiting for approval, approved, published, refused, expired, failed or cancelled), what it is doing now, the orders it reads and the pages read, the question a report of more than 12 months asks and its answer, the totals once saved, who approved it and when, why publishing was refused, who cancelled it and why, and when it ended.';
COMMENT ON TABLE public.sales_report_lines IS
  'The lines of each saved sales report: one per month of its period, one per product sold and one per customer who bought, with orders, units and revenue in cents. A line is saved at most once per run.';

-- 4. The connector role may move a run along these columns too, and still never change org_id, the
-- run ID, the period, created_by or request_id, never delete a run, and never change a line.
GRANT UPDATE (orders_to_read, pages_total, pages_read, asked_at, answer_by, answer, answered_at, cancelled_by,
  cancel_reason, updated_at) ON public.sales_reports TO stockroom_app;
