-- 0006_playbook.sql: the company's own rules for its stockroom, one line each, in its managers' words.
--
-- The server shows them as data, never as its own instructions: as the skill company-playbook, and in get_company.

CREATE TABLE public.playbook_lines (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- The same words as PLAYBOOK_KINDS in src/tenancy/playbook.ts.
  kind text NOT NULL CHECK (kind IN ('reorder_rules', 'approval_rules')),
  position integer NOT NULL CHECK (position BETWEEN 1 AND 12),
  line text NOT NULL CHECK (line = btrim(line) AND char_length(line) BETWEEN 1 AND 200 AND line !~ '[[:cntrl:]]'),
  PRIMARY KEY (org_id, kind, position)
);
COMMENT ON TABLE public.playbook_lines IS
  'Each company''s own rules for reordering and approving, in order, as its managers wrote them. Managers replace a whole list at a time.';

ALTER TABLE public.playbook_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.playbook_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.playbook_lines
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.playbook_lines FROM CURRENT_USER;
GRANT SELECT, INSERT, DELETE ON public.playbook_lines TO stockroom_app;
