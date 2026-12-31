-- SQL Editor step 2 of 2. Run this entire file once on the intended new project.
BEGIN;
-- RLS hides expired reports immediately. Purge content and derived records each minute.
create extension if not exists pg_cron;
select cron.schedule('purge-expired-checker-reports','* * * * *',
  'delete from public.runs where expires_at <= now()');
COMMIT;
