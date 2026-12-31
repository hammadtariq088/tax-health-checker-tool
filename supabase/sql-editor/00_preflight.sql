-- Read only. Use a fresh dedicated Supabase project. Stop if any rows appear.
select 'Existing table or view: ' || c.relname as issue
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in
 ('organisations','memberships','settings','versions','chunks','rules',
  'indexing_jobs','reviewer_decisions','runs','findings','usage_limits')
union all select 'Existing schema: checker_private' where to_regnamespace('checker_private') is not null
union all select 'Existing RPC: ' || proname from pg_proc
 where pronamespace='public'::regnamespace and proname in ('match_chunks','reserve_usage','publish_run')
union all select 'Existing bucket: guidance' from storage.buckets where id='guidance' or name='guidance'
union all select 'Review existing Storage policy: ' || policyname from pg_policies
 where schemaname='storage' and tablename='objects'
union all select 'vector is already installed outside extensions' from pg_extension
 where extname='vector' and extnamespace<>'extensions'::regnamespace
union all select 'Missing extension: ' || item from (values ('vector'),('pg_cron')) required(item)
 where not exists(select from pg_available_extensions where name=item);
