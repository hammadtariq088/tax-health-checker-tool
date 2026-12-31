-- SQL Editor step 1 of 2. Run this entire file once on the intended new project.
BEGIN;
create extension if not exists vector with schema extensions;
create schema checker_private;
revoke all on schema checker_private from public, anon, authenticated;

create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null
);
create table public.memberships (
  user_id uuid primary key references auth.users on delete cascade,
  org_id uuid not null references public.organisations,
  role text not null check (role in ('admin', 'member')),
  unique(user_id, org_id)
);
create table public.settings (
  org_id uuid not null references public.organisations,
  year integer not null check (year between 2000 and 2099),
  min_score float8 not null check (min_score between 0 and 1),
  enabled boolean not null default false,
  jurisdiction text not null default 'PK' check (jurisdiction = 'PK'),
  taxpayer_class text not null default 'individual' check (taxpayer_class = 'individual'),
  primary key (org_id, year)
);

-- Only guidance enters Storage. No browser writes, public links or original names.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('guidance', 'guidance', false, 10485760, array[
  'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
]);

create table public.versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  year integer not null,
  foreign key (org_id, year) references public.settings,
  previous_id uuid,
  actor_id uuid not null,
  path text not null unique check (
    split_part(path, '/', 1) = org_id::text and path ~ '^[^/]+/[a-zA-Z0-9_-]+[.](pdf|docx)$'
  ),
  title text not null check (length(title) between 1 and 200),
  status text not null default 'draft' check (status in
    ('draft','processing','ready','approved','failed','archived')),
  fingerprint text,
  model text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index versions_scope on public.versions (org_id,year,status,model);
create unique index distinct_guidance on public.versions (org_id,year,model,fingerprint)
  where status in ('ready','approved');

create table public.chunks (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.versions on delete cascade,
  location text not null,
  text text not null,
  fingerprint text not null,
  embedding extensions.vector(1536) not null
);
create index chunk_parent on public.chunks (version_id,fingerprint);

create table public.rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  year integer not null,
  foreign key (org_id, year) references public.settings,
  actor_id uuid not null,
  title text not null check (length(title) between 1 and 200),
  field text not null check (length(field) between 1 and 120),
  operator text not null check (operator in ('eq','neq','gt','lt')),
  other_field text check (length(other_field) between 1 and 120),
  threshold text check (threshold ~ '^-?[0-9]+([.][0-9]+)?$'),
  check (num_nonnulls(other_field,threshold) = 1),
  severity text not null check (severity in ('Significant','Moderate','Low')),
  query text not null check (length(query) between 1 and 1000),
  chunk_id uuid not null references public.chunks on delete cascade,
  approved boolean not null default false,
  created_at timestamptz not null default now()
);
create index rule_source on public.rules(chunk_id);
create index rule_scope on public.rules(org_id,year,approved);

create table public.indexing_jobs (
  id bigint generated always as identity primary key,
  version_id uuid not null references public.versions on delete cascade,
  status text not null check (status in ('processing','ready','failed')),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz
);
create unique index one_job on public.indexing_jobs(version_id) where status = 'processing';
create table public.reviewer_decisions (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organisations,
  actor_id uuid not null,
  kind text not null check (kind in ('version','rule')),
  target_id uuid not null,
  decision text not null,
  decided_at timestamptz not null default clock_timestamp()
);

create table public.runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  user_id uuid not null,
  foreign key (user_id, org_id) references public.memberships(user_id,org_id) on delete cascade,
  year integer not null,
  foreign key (org_id, year) references public.settings,
  created_at timestamptz not null default now(),
  synthetic boolean not null default true,
  consent_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  status text not null default 'processing' check (status in ('processing','partial','complete','failed')),
  checked integer not null default 0 check (checked >= 0),
  total integer not null default 0 check (total >= checked),
  finding_count integer not null default 0 check (finding_count >= 0)
);
create index runs_owner on public.runs(user_id,org_id);
create index runs_expiration on public.runs(expires_at);

create table public.findings (
  run_id uuid not null references public.runs on delete cascade,
  position integer not null check (position > 0),
  payload jsonb not null check (payload->>'status' is not distinct from 'verified'),
  primary key(run_id, position)
);
create table public.usage_limits (
  user_id uuid primary key references public.memberships on delete cascade,
  day_start date not null,
  units bigint not null,
  hour_start timestamptz not null,
  requests int not null
);

-- The API verifies the human actor, then the write triggers recheck membership.
create function checker_private.review_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select from public.memberships
      where user_id = new.actor_id and org_id = new.org_id and role = 'admin') then
    raise exception 'Admin required' using errcode = '42501';
  end if;
  if tg_op='INSERT' and new.previous_id is not null then
    -- Creating a replacement and withdrawing its predecessor must commit together.
    update public.versions set status='archived',actor_id=new.actor_id
      where id=new.previous_id and org_id=new.org_id and year=new.year and status<>'archived';
    if not found then raise exception 'No matching active version'; end if;
  end if;
  if tg_op = 'UPDATE' then
    if (old.org_id,old.year,old.path) is distinct from (new.org_id,new.year,new.path)
       or (old.status = 'archived' and new.status <> 'archived')
       or (old.status = 'approved' and new.status <> 'archived') then
      raise exception 'Create a replacement version';
    end if;
    if old.status = 'processing' then
      update public.indexing_jobs set status = case when new.status='ready' then 'ready' else 'failed' end,
        finished_at=clock_timestamp() where version_id=old.id and status='processing';
    end if;
  end if;
  if new.status='approved' and (tg_op='INSERT' or old.status <> 'ready' or
     new.fingerprint is null or new.model is null or
     not exists (select from public.chunks where version_id=new.id)) then
    raise exception 'Only indexed versions can be approved';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger validate_version before insert or update on public.versions
  for each row execute function checker_private.review_version();

create function checker_private.track_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status='processing' then
    insert into public.indexing_jobs(version_id,status) values(new.id,'processing');
  elsif new.status in ('approved','archived') then
    insert into public.reviewer_decisions(org_id,actor_id,kind,target_id,decision)
      values(new.org_id,new.actor_id,'version',new.id,new.status);
    if new.status='archived' then
      update public.rules r set approved=false, actor_id=new.actor_id
      from public.chunks c where r.chunk_id=c.id and c.version_id=new.id and r.approved;
    end if;
  end if;
  return null;
end $$;
create trigger track_version after insert or update on public.versions
  for each row execute function checker_private.track_version();

create function checker_private.review_rule() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select from public.memberships
      where user_id=new.actor_id and org_id=new.org_id and role='admin') then
    raise exception 'Admin required' using errcode = '42501';
  end if;
  perform 1 from public.chunks c join public.versions v on v.id=c.version_id
    where c.id=new.chunk_id and v.year=new.year and v.org_id=new.org_id
      and (not new.approved or v.status='approved') for share of v;
  if not found then raise exception 'Rule requires matching source'; end if;
  insert into public.reviewer_decisions(org_id,actor_id,kind,target_id,decision)
  values(new.org_id,new.actor_id,'rule',new.id,case when new.approved then 'approved' else 'unapproved' end);
  return new;
end $$;
create trigger validate_rule after insert or update on public.rules
  for each row execute function checker_private.review_rule();

-- Exact ranking over the eligible scope prevents vector index pre-filter loss.
create function public.match_chunks(p_user uuid,p_org uuid,p_year int,p_model text,
    p_embedding extensions.vector(1536),p_limit int)
returns table(id uuid, version_id uuid, location text, text text, fingerprint text, score float8)
language sql stable security invoker set search_path = '' as $$
  with eligible as materialized (
    select c.id,c.version_id,c.location,c.text,c.fingerprint,c.embedding,s.min_score
    from public.settings s join public.versions v using (org_id,year)
    join public.chunks c on c.version_id=v.id
    join public.memberships m on m.org_id=s.org_id and m.user_id=p_user
    where s.org_id=p_org and s.year=p_year and s.enabled
      and s.jurisdiction='PK' and s.taxpayer_class='individual'
      and v.status='approved' and v.model=p_model
  ), scored as (
    select e.*, 1-(e.embedding operator(extensions.<=>) p_embedding) as score from eligible e
  )
  select r.id,r.version_id,r.location,r.text,r.fingerprint,r.score from scored r
  where r.score between r.min_score and 1
  order by r.score desc, r.id limit greatest(1,least(5,p_limit))
$$;

-- Reserve worst-case usage before provider calls. Concurrent requests share one row lock.
create function public.reserve_usage(p_user uuid,p_units int,p_limit int,p_runs int)
returns boolean language plpgsql security invoker set search_path='' set timezone='UTC' as $$
declare
  hour_ts timestamptz := date_trunc('hour',now());
begin
  if p_units < 0 or p_units > p_limit or p_runs not in (0,1) or num_nulls(p_units,p_limit,p_runs)>0
    or not exists (select from public.memberships where user_id=p_user) then return false; end if;
  insert into public.usage_limits as u(user_id,day_start,units,hour_start,requests)
    values (p_user,current_date,p_units,hour_ts,p_runs)
  on conflict (user_id) do update set
    day_start=current_date, units=case when u.day_start=current_date then u.units else 0 end+p_units,
    hour_start=hour_ts, requests=case when u.hour_start=hour_ts then u.requests else 0 end+p_runs
  where (u.day_start<>current_date or u.units+p_units<=p_limit)
    and (u.hour_start<>hour_ts or u.requests+p_runs<=10);
  return found;
end $$;

revoke all on function public.match_chunks(uuid,uuid,int,text,extensions.vector,int),
  public.reserve_usage(uuid,int,int,int) from public, anon, authenticated;
grant execute on function public.match_chunks(uuid,uuid,int,text,extensions.vector,int),
  public.reserve_usage(uuid,int,int,int) to service_role;

do $$
declare t text;
begin
  foreach t in array array['organisations','memberships','settings','versions','chunks','rules',
    'indexing_jobs','reviewer_decisions','runs','findings','usage_limits'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select,insert,update,delete on public.%I to service_role',t);
  end loop;
end $$;
grant usage on sequence public.indexing_jobs_id_seq, public.reviewer_decisions_id_seq to service_role;
grant select on public.memberships,public.settings,public.versions,public.chunks,public.rules,
  public.runs,public.findings to authenticated;

create policy own_membership on public.memberships for select to authenticated using (user_id=(select auth.uid()));
create policy admin_settings on public.settings for select to authenticated using
  (org_id in (select m.org_id from public.memberships m where m.role='admin'));
create policy admin_versions on public.versions for select to authenticated using
  (org_id in (select m.org_id from public.memberships m where m.role='admin'));
create policy admin_chunks on public.chunks for select to authenticated using
  (version_id in (select v.id from public.versions v where v.status<>'archived'));
create policy admin_rules on public.rules for select to authenticated using
  (org_id in (select m.org_id from public.memberships m where m.role='admin'));
create policy admin_files on storage.objects for select to authenticated using
  (bucket_id='guidance' and name in (select v.path from public.versions v where v.status<>'archived'));
create policy own_runs on public.runs for select to authenticated using (
  user_id=(select auth.uid()) and org_id in (select m.org_id from public.memberships m)
  and expires_at > now()
);
create policy visible_findings on public.findings for select to authenticated using (
  position<=3 and run_id in (select r.id from public.runs r where r.status in ('complete','partial'))
);

-- Changes to reviewed checks first return them to draft. The timestamp prevents
-- publishing against a rule that was edited and re-approved during a run.
alter table public.rules add column updated_at timestamptz not null default clock_timestamp();
create function checker_private.guard_rule() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.approved and (to_jsonb(new) - array['approved','actor_id'])
      is distinct from (to_jsonb(old) - array['approved','actor_id']) then
    raise exception 'Save changes as draft before approval';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger guard_rule before update on public.rules
  for each row execute function checker_private.guard_rule();

-- Lock source and rule rows until the report and findings commit together.
create function public.publish_run(p_user uuid,p_id uuid,p_checked int,p_rules uuid[],
  p_model text,p_score float8,p_findings jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  review public.runs;
  rule_count int := cardinality(p_rules);
  matches int;
  found_count int;
begin
  if num_nulls(p_user,p_id,p_checked,p_rules,p_model,p_score,p_findings)>0
     or rule_count=0 or p_checked not between 0 and rule_count
     or jsonb_typeof(p_findings)<>'array' then return false; end if;
  found_count:=jsonb_array_length(p_findings);
  if found_count>p_checked then return false; end if;

  select r.* into review from public.runs r
    join public.memberships m using (user_id,org_id)
    join public.settings s using (org_id,year)
    where r.id=p_id and r.user_id=p_user and r.status='processing' and r.expires_at>now()
      and s.enabled and s.min_score=p_score
    for update of r for share of s,m;
  if not found then return false; end if;

  perform 1 from public.versions v join public.chunks c on c.version_id=v.id
    join public.rules r on r.chunk_id=c.id
    where r.id=any(p_rules) and r.org_id=review.org_id and r.year=review.year and r.approved
      and v.org_id=r.org_id and v.year=r.year and v.status='approved' and v.model=p_model
      and r.updated_at<=review.created_at
    for share of v,c,r;
  get diagnostics matches = row_count;
  if matches<>rule_count then return false; end if;

  select count(distinct r.id) into matches from jsonb_array_elements(p_findings) item
    join public.rules r on r.id::text=item->>'checkId'
    join public.chunks c on c.id=r.chunk_id
    where r.id=any(p_rules) and item->>'status'='verified'
      and item->>'title'=r.title and item->>'severity'=r.severity
      and item->>'chunkId'=c.id::text and item->>'versionId'=c.version_id::text
      and item->>'location'=c.location;
  if matches<>found_count then return false; end if;

  insert into public.findings(run_id,position,payload)
    select p_id,ord,item from jsonb_array_elements(p_findings) with ordinality as f(item,ord);
  update public.runs set checked=p_checked,total=rule_count,finding_count=found_count,
    status=case when p_checked=rule_count then 'complete' else 'partial' end where id=p_id;
  return true;
end $$;

revoke all on function public.publish_run(uuid,uuid,int,uuid[],text,float8,jsonb) from public,anon,authenticated;
grant execute on function public.publish_run(uuid,uuid,int,uuid[],text,float8,jsonb) to service_role;

-- Late indexing attempts cannot overwrite reviewed text. A parent deletion
-- cascades after removing the parent row, which is the only other allowed case.
create function checker_private.guard_chunk() returns trigger
language plpgsql set search_path='' as $$
declare state text;
begin
  if tg_op='UPDATE' then raise exception 'Replace the document to change its chunks'; end if;
  select v.status into state from public.versions v
    where v.id=case when tg_op='DELETE' then old.version_id else new.version_id end
    for share;
  if state is distinct from 'processing' and not (tg_op='DELETE' and state is null)
    then raise exception 'Indexing is closed'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger guard_chunk before insert or update or delete on public.chunks
  for each row execute function checker_private.guard_chunk();
COMMIT;
