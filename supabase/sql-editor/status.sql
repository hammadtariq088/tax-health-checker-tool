-- Optional read-only diagnostic. Safe before either migration. Run as the
-- database administrator in SQL Editor. No account or document data is returned.
with expected(name) as (
  values ('organisations'),('memberships'),('settings'),('versions'),('chunks'),
    ('rules'),('indexing_jobs'),('reviewer_decisions'),('runs'),('findings'),('usage_limits')
), checker as (
  select e.name, c.oid, c.relrowsecurity
  from expected e left join pg_class c
  on c.relnamespace='public'::regnamespace and c.relname=e.name and c.relkind='r'
)
select
  (select count(oid) from checker) as tables_of_11,
  (select count(*) from checker where relrowsecurity) as rls_tables_of_11,
  (select array_agg(name order by name) from checker where oid is null) as missing_tables,
  (select array_agg(policyname order by policyname) from pg_policies
    where (schemaname='public' and tablename in (select name from expected))
       or (schemaname='storage' and tablename='objects' and policyname='admin_files')) as checker_policies,
  (select count(*) from pg_proc where pronamespace='public'::regnamespace
    and proname in ('match_chunks','reserve_usage','publish_run')) as rpcs_of_3,
  exists(select from storage.buckets where id='guidance' and not public) as private_guidance,
  exists(select from pg_available_extensions where name='vector') as vector_available,
  (select extnamespace::regnamespace::text from pg_extension where extname='vector') as vector_schema,
  exists(select from pg_available_extensions where name='pg_cron') as cron_available,
  exists(select from pg_extension where extname='pg_cron') as cron_installed,
  exists(select from auth.users where email_confirmed_at is not null) as confirmed_user_exists;

-- If cron_installed is true, select the following query without the comment
-- markers and run separately. Expect one active row scheduled every minute.
-- select active, schedule from cron.job where jobname='purge-expired-checker-reports';
