-- 0001_connector_role.sql: the role the Worker connects as, through Hyperdrive.
--
-- It is made here, in SQL, on purpose. On Neon, a role made in the console, the command-line tool or the API
-- joins neon_superuser, which can bypass row-level security. A role made with SQL doesn't, so stockroom_app is
-- held to the rules that every later migration forces on its tables.
--
-- It starts without a login: `npm run db:connector` gives it one, with a new random password, and never prints
-- it. It starts without rights too: each table's migration grants exactly what the server's tools need, and there
-- are no default privileges, so a new table stays closed until someone decides.

DO $$
BEGIN
  -- A role of this name that can bypass the rules, or borrow that power from a role it belongs to, would undo
  -- the point of this file. It can only come from outside the migrations.
  IF EXISTS (
    SELECT FROM pg_roles app
     WHERE app.rolname = 'stockroom_app'
       AND (app.rolsuper OR app.rolbypassrls
            OR EXISTS (SELECT FROM pg_roles r
                        WHERE (r.rolsuper OR r.rolbypassrls) AND pg_has_role(app.oid, r.oid, 'MEMBER')))
  ) THEN
    RAISE EXCEPTION 'stockroom_app exists and can bypass row-level security. Drop it in the Neon console, then run the migrations again.';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'stockroom_app') THEN
    CREATE ROLE stockroom_app NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END $$;

-- No statement can hang a call. As a setting of the role, it holds for every session, and costs the Worker no
-- statement per call.
ALTER ROLE stockroom_app SET statement_timeout = '5s';

-- The database's name differs between Neon and the tests, so it is read, not written in.
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO stockroom_app', current_database());
END $$;

GRANT USAGE ON SCHEMA public TO stockroom_app;
