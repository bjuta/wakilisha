-- Disposable local replay parity for the existing Production pg_cron dependency.
-- Supabase CLI runs supabase/roles.sql BEFORE applying timestamped migrations.
-- This file is NOT a Production migration or a cron scheduler.
-- It prevents clean local replay from missing cron.job and the hosted reader identity.
-- Production pg_cron is already installed. Do not use --include-roles remotely.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

-- Local-only parity with the hosted platform-managed reader. No login, secret,
-- membership or table grants. Never use --include-roles against Production.
DO $local_reader$
BEGIN
  IF to_regrole('supabase_read_only_user') IS NULL THEN
    CREATE ROLE supabase_read_only_user NOLOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION BYPASSRLS;
  END IF;
END
$local_reader$;
