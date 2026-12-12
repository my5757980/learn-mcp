-- 0020_audit_log.sql: the audit log of tool calls (step 16; specs/step-16-security-hardening/spec.md
-- US5, FR-008; plan.md, decision 4; src/security/audit.ts).
--
-- One row per tool call: the company, the person's ID, the tool, when, how it ended, how long it took
-- and the request. Never the arguments, the results, an email or a name: what a person asks for can hold
-- personal data, and a security reviewer must be able to read the log without seeing anyone's data.
--
-- Every tenant database gets every migration, so a dedicated company's log lives in its own database.
--
-- Append-only, with the same rules as every business table: row-level security enabled and forced, one
-- company_rows policy, and the owner's TRUNCATE revoked. The connector role may add rows and read its
-- company's rows, and nothing else, so the server can never change or remove what it logged.

CREATE TABLE public.audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  at timestamptz NOT NULL DEFAULT now(),
  user_id text NOT NULL CHECK (user_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  tool text NOT NULL CHECK (tool ~ '^[a-z_]{1,64}$'),
  outcome text NOT NULL CHECK (outcome IN ('ok', 'error', 'input_required', 'rate_limited', 'insufficient_scope', 'failed')),
  request_id text NOT NULL CHECK (char_length(request_id) BETWEEN 1 AND 100),
  duration_ms integer NOT NULL CHECK (duration_ms >= 0)
);

CREATE INDEX audit_log_by_time ON public.audit_log (org_id, at);

COMMENT ON TABLE public.audit_log IS
  'One row per tool call in the company: who called (their ID), the tool, how it ended, how long it took, when, and the request. Never the arguments, the results, an email or a name. Rows are only ever added.';

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.audit_log
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

REVOKE TRUNCATE ON public.audit_log FROM CURRENT_USER;
GRANT SELECT, INSERT ON public.audit_log TO stockroom_app;
