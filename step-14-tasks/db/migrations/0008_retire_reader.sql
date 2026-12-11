-- 0008_retire_reader.sql: step 05's read-only account, retired (FR-009; research R13).
--
-- The Worker now connects as stockroom_app (migration 0007), so stockroom_reader loses every right
-- that 0006 gave it, and its login. The role itself stays, which keeps this file safe to run again.
-- Step 05's live server is untouched: it reads its own branch, step-05, where 0008 never runs.

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'stockroom_reader') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public, staging FROM stockroom_reader;
    -- 0006 set these defaults for the role that runs the migrations, which runs this file too.
    ALTER DEFAULT PRIVILEGES IN SCHEMA public, staging REVOKE SELECT ON TABLES FROM stockroom_reader;
    REVOKE USAGE ON SCHEMA public, staging FROM stockroom_reader;
    EXECUTE format('REVOKE CONNECT ON DATABASE %I FROM stockroom_reader', current_database());
    ALTER ROLE stockroom_reader NOLOGIN;
  END IF;
END $$;
