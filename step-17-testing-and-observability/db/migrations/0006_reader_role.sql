-- 0006_reader_role.sql: the read-only account the Worker uses (FR-014, research R4).
--
-- The Worker never connects as the owner. stockroom_reader can read the business and staging
-- tables and nothing else, and every transaction it starts is read-only by default. So even a bug
-- in a query can't change data. The role starts without a login: `npm run db:reader` gives it one,
-- with a new random password, and stores the connection string without printing it.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'stockroom_reader') THEN
    CREATE ROLE stockroom_reader NOLOGIN;
  END IF;
END $$;

-- The database's name differs between Neon (neondb) and the tests, so it is read, not written in.
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO stockroom_reader', current_database());
END $$;

GRANT USAGE ON SCHEMA public, staging TO stockroom_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public, staging TO stockroom_reader;
-- Tables that later migrations create in these schemas are readable too.
ALTER DEFAULT PRIVILEGES IN SCHEMA public, staging GRANT SELECT ON TABLES TO stockroom_reader;

ALTER ROLE stockroom_reader SET default_transaction_read_only = on;

-- Nothing on the meta schema: the migration record is the owner's business.
