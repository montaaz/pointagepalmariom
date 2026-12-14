-- Wipes ALL business data (employees, punches, payroll, notifications).
-- Keeps the login accounts.   psql -h localhost -U postgres -d palmariom -f db/reset_demo.sql
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
           AND (tablename ~ '^\d{4}_\d{2}_\d{2}$' OR tablename ~ '^paiecurrent_\d{4}_\d{2}$') LOOP
    EXECUTE format('DROP TABLE public.%I', r.tablename);
  END LOOP;
END $$;
TRUNCATE public.users, public.notifications RESTART IDENTITY CASCADE;
