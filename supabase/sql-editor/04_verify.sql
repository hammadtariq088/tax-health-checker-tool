-- Read only. On a new installation all columns should be true.
select
  exists(select from public.memberships where role='admin') as has_admin,
  (select count(*)=11 and bool_and(relrowsecurity) from pg_class
    where relnamespace='public'::regnamespace and relname in
    ('organisations','memberships','settings','versions','chunks','rules',
     'indexing_jobs','reviewer_decisions','runs','findings','usage_limits')) as rls_enabled,
  exists(select from storage.buckets where id='guidance' and not public) as private_bucket,
  exists(select from pg_extension where extname='vector' and extnamespace='extensions'::regnamespace) as vector_ready,
  exists(select from cron.job where jobname='purge-expired-checker-reports' and active) as cleanup_scheduled,
  not exists(select from public.versions) as empty_library,
  not exists(select from public.rules) as no_rules,
  (select count(*)=3 and bool_and(has_function_privilege('service_role',oid,'execute')
    and not has_function_privilege('authenticated',oid,'execute')
    and not has_function_privilege('anon',oid,'execute'))
    from pg_proc where pronamespace='public'::regnamespace and proname in
    ('match_chunks','reserve_usage','publish_run')) as server_only_rpcs;
