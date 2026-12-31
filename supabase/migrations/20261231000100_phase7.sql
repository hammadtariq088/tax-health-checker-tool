-- Phase 7: run once in SQL Editor after the two 20261230 migrations.
BEGIN;
-- The year is unknown until private extraction. Existing versions keep their metadata.
alter table public.versions alter column year drop not null,
  add column byte_size integer check(byte_size between 1 and 10485760),
  add constraint indexed_year_required check(status not in ('ready','approved') or year is not null);
alter table public.rules add column automatic boolean not null default false;

create or replace function checker_private.review_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select from public.memberships
      where user_id = new.actor_id and org_id = new.org_id and role = 'admin') then
    raise exception 'Admin required' using errcode = '42501';
  end if;
  if tg_op='INSERT' and new.previous_id is not null then
    -- Creating a replacement and withdrawing its predecessor must commit together.
    update public.versions set status='archived',actor_id=new.actor_id
      where id=new.previous_id and org_id=new.org_id and (new.year is null or year=new.year) and status<>'archived';
    if not found then raise exception 'No matching active version'; end if;
  end if;
  if tg_op = 'UPDATE' then
    if (old.org_id,old.path) is distinct from (new.org_id,new.path)
       or (old.year is distinct from new.year and not
           (old.year is null and old.status='processing' and new.status='ready' and new.year is not null))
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
     new.year is null or new.fingerprint is null or new.model is null or
     not exists (select from public.chunks where version_id=new.id)) then
    raise exception 'Only indexed versions can be approved';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;
-- Store the extracted declarations in the same transaction that completes indexing.
create function public.finish_guidance_index(p_actor uuid,p_org uuid,p_id uuid,
  p_started timestamptz,p_year int,p_fingerprint text,p_checks jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare n int;
begin
  if p_checks is null or jsonb_typeof(p_checks)<>'array' then return false; end if;
  update public.versions set year=p_year, fingerprint=p_fingerprint, actor_id=p_actor,
    status='ready', error=case when jsonb_array_length(p_checks)=0
      then 'Insufficient evidence for an explicit comparison and severity.' end
    where id=p_id and org_id=p_org and updated_at=p_started and status='processing';
  if not found then return false; end if;
  insert into public.rules(org_id,year,actor_id,title,field,operator,other_field,threshold,severity,query,chunk_id,automatic)
    select p_org,p_year,p_actor,x.title,x.field,x.operator,x.other_field,x.threshold,x.severity,x.query,x.chunk_id,true
    from jsonb_to_recordset(p_checks) as x(title text,field text,operator text,other_field text,threshold text,
      severity text,query text,chunk_id uuid)
    join public.chunks c on c.id=x.chunk_id and c.version_id=p_id and strpos(c.text,x.query)>0;
  get diagnostics n=row_count;
  if n<>jsonb_array_length(p_checks) then raise exception 'Source mismatch'; end if;
  return true;
end $$;
revoke all on function public.finish_guidance_index(uuid,uuid,uuid,timestamptz,int,text,jsonb) from public,anon,authenticated;
grant execute on function public.finish_guidance_index(uuid,uuid,uuid,timestamptz,int,text,jsonb) to service_role;

create function checker_private.activate_document_checks() returns trigger
language plpgsql set search_path='' as $$
begin
  update public.rules r set approved=true, actor_id=new.actor_id
  from public.chunks c where r.automatic and r.chunk_id=c.id and c.version_id=new.id and not r.approved;
  return null;
end $$;
create trigger activate_checks after update on public.versions
  for each row when (new.status='approved' and old.status='ready')
  execute function checker_private.activate_document_checks();

-- Aggregate totals outlive report expiry without retaining taxpayer information.
alter table public.organisations add column scan_count bigint not null default 0;
update public.organisations o set scan_count=(select count(*) from public.runs r where r.org_id=o.id);
create function checker_private.count_scans() returns trigger
language plpgsql set search_path='' as $$
begin
  update public.organisations set scan_count=scan_count+1 where id=new.org_id;
  return null;
end $$;
create trigger count_scans after insert on public.runs for each row execute function checker_private.count_scans();
-- Server-only guest capabilities. No Auth user, email, raw token or IP is stored.
create table public.guest_sessions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations,
  token_hash text unique not null check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  unique(id,org_id),
  day_start date not null default current_date,
  units int not null default 0,
  hour_start timestamptz not null default date_trunc('hour',now()),
  requests int not null default 0
);
create index guest_expiration on public.guest_sessions(expires_at);
create table public.guest_limits (
  org_id uuid primary key references public.organisations,
  day_start date not null default current_date,
  units int not null default 0,
  hour_start timestamptz not null default date_trunc('hour',now()),
  requests int not null default 0,
  sessions int not null default 0
);
alter table public.guest_sessions enable row level security;
alter table public.guest_limits enable row level security;
revoke all on public.guest_sessions,public.guest_limits from public,anon,authenticated;
grant select,insert,update,delete on public.guest_sessions,public.guest_limits to service_role;

-- Preserve existing member reports and RLS. A guest has no auth.uid() match.
alter table public.runs
  alter column user_id drop not null,
  add column guest_id uuid,
  add constraint single_owner check (num_nonnulls(user_id,guest_id)=1),
  add foreign key (guest_id,org_id) references public.guest_sessions(id,org_id) on delete cascade;
create index runs_guest on public.runs(guest_id,org_id,created_at desc) where guest_id is not null;

-- p_hours=0 is read-only. Only a fresh random capability may create a new session.
create function public.guest_session(p_org uuid,p_hash text,p_hours int)
returns uuid language plpgsql security invoker set search_path='' set timezone='UTC' as $$
declare
  visitor uuid;
  hour_ts timestamptz := date_trunc('hour',now());
begin
  if num_nulls(p_org,p_hash,p_hours)>0 or p_hash !~ '^[0-9a-f]{64}$'
     or p_hours not between 0 and 169 then return null; end if;
  if p_hours=0 then
    select id into visitor from public.guest_sessions
      where org_id=p_org and token_hash=p_hash and expires_at>now();
    return visitor;
  end if;

  insert into public.guest_limits(org_id) values(p_org) on conflict do nothing;
  perform 1 from public.guest_limits where org_id=p_org for update;
  update public.guest_sessions set expires_at=greatest(expires_at,now()+make_interval(hours=>p_hours))
    where org_id=p_org and token_hash=p_hash and expires_at>now() returning id into visitor;
  if found then return visitor; end if;
  if exists(select from public.guest_sessions where token_hash=p_hash) then return null; end if;

  -- A fresh cookie for each scan cannot evade the creation cap.
  update public.guest_limits set hour_start=hour_ts,
    requests=case when hour_start=hour_ts then requests else 0 end,
    sessions=case when hour_start=hour_ts then sessions+1 else 1 end
    where org_id=p_org and (hour_start<>hour_ts or sessions<100);
  if not found then return null; end if;
  insert into public.guest_sessions(org_id,token_hash,expires_at)
    values(p_org,p_hash,now()+make_interval(hours=>p_hours)) returning id into visitor;
  return visitor;
end $$;

-- Reserve each scan before parsing and each model request before dispatch.
-- The organisation cap also applies when clients repeatedly clear cookies.
create function public.reserve_guest_usage(p_guest uuid,p_org uuid,p_units int,p_runs int)
returns boolean language plpgsql security invoker set search_path='' set timezone='UTC' as $$
declare
  hour_ts timestamptz := date_trunc('hour',now());
begin
  if num_nulls(p_guest,p_org,p_units,p_runs)>0 or p_units not between 0 and 200000
    or p_runs not in (0,1) then return false; end if;
  perform 1 from public.guest_limits where org_id=p_org
    and (day_start<>current_date or units+p_units<=2000000)
    and (hour_start<>hour_ts or requests+p_runs<=100) for update;
  if not found then return false; end if;
  update public.guest_sessions set
    day_start=current_date,units=case when day_start=current_date then units else 0 end+p_units,
    hour_start=hour_ts,requests=case when hour_start=hour_ts then requests else 0 end+p_runs
    where id=p_guest and org_id=p_org and expires_at>now()
      and (day_start<>current_date or units+p_units<=200000)
      and (hour_start<>hour_ts or requests+p_runs<=10);
  if not found then return false; end if;
  update public.guest_limits set
    day_start=current_date,units=case when day_start=current_date then units else 0 end+p_units,
    hour_start=hour_ts,requests=case when hour_start=hour_ts then requests else 0 end+p_runs,
    sessions=case when hour_start=hour_ts then sessions else 0 end
    where org_id=p_org;
  return true;
end $$;

create function public.match_guest_chunks(p_guest uuid,p_org uuid,p_year int,p_model text,
    p_embedding extensions.vector(1536),p_limit int)
returns table(id uuid, version_id uuid, location text, text text, fingerprint text, score float8)
language sql stable security invoker set search_path = '' as $$
  with eligible as materialized (
    select c.id,c.version_id,c.location,c.text,c.fingerprint,c.embedding,s.min_score
    from public.settings s join public.versions v using (org_id,year)
    join public.chunks c on c.version_id=v.id
    join public.guest_sessions g on g.org_id=s.org_id and g.id=p_guest and g.expires_at>now()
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

create function public.publish_guest_run(p_guest uuid,p_id uuid,p_checked int,p_rules uuid[],
  p_model text,p_score float8,p_findings jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  review public.runs;
  rule_count int := cardinality(p_rules);
  matches int;
  found_count int;
begin
  if num_nulls(p_guest,p_id,p_checked,p_rules,p_model,p_score,p_findings)>0
     or rule_count not between 1 and 50 or p_checked not between 1 and rule_count
     or jsonb_typeof(p_findings)<>'array' then return false; end if;
  found_count:=jsonb_array_length(p_findings);
  if found_count>p_checked then return false; end if;

  select r.* into review from public.runs r
    join public.guest_sessions g on g.id=r.guest_id and g.org_id=r.org_id
    join public.settings s on s.org_id=r.org_id and s.year=r.year
    where r.id=p_id and r.guest_id=p_guest and g.expires_at>now() and r.status='processing' and r.expires_at>now()
      and s.enabled and s.min_score=p_score
    for update of r for share of s,g;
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

revoke all on function public.guest_session(uuid,text,int),
  public.reserve_guest_usage(uuid,uuid,int,int),
  public.match_guest_chunks(uuid,uuid,int,text,extensions.vector,int),
  public.publish_guest_run(uuid,uuid,int,uuid[],text,float8,jsonb) from public,anon,authenticated;
grant execute on function public.guest_session(uuid,text,int),
  public.reserve_guest_usage(uuid,uuid,int,int),
  public.match_guest_chunks(uuid,uuid,int,text,extensions.vector,int),
  public.publish_guest_run(uuid,uuid,int,uuid[],text,float8,jsonb) to service_role;
-- Contact consent and follow-up are separate from report access.
create table public.whatsapp_leads (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations,
  whatsapp_number text not null check (whatsapp_number ~ '^\+[1-9][0-9]{6,14}$'),
  country_code text not null check (country_code ~ '^\+[1-9][0-9]{0,2}$'),
  check (starts_with(whatsapp_number,country_code)),
  report_id uuid references public.runs(id) on delete set null,
  -- Findings currently use a private run position. Do not expose hidden IDs to acquire leads.
  finding_id uuid,
  source text not null check(source in ('Sample','Report','Synthetic')),
  status text not null default 'New' check(status in ('New','Contacted','Qualified','Converted','Closed')),
  consent_given boolean not null check(consent_given),
  consent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index whatsapp_leads_recent on public.whatsapp_leads(organisation_id,created_at desc,id);
create index whatsapp_leads_report on public.whatsapp_leads(report_id);
create unique index whatsapp_leads_once_sample on public.whatsapp_leads(organisation_id,whatsapp_number) where source='Sample';
create unique index whatsapp_leads_once_report on public.whatsapp_leads(report_id,whatsapp_number) where report_id is not null;

create function checker_private.touch_lead() returns trigger
language plpgsql set search_path='' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger touch_lead before update on public.whatsapp_leads for each row execute function checker_private.touch_lead();

alter table public.whatsapp_leads enable row level security;
revoke all on public.whatsapp_leads from public,anon,authenticated;
grant select,update(status),delete on public.whatsapp_leads to authenticated;
grant select,insert,update,delete on public.whatsapp_leads to service_role;
create policy lead_admin on public.whatsapp_leads for all to authenticated
  using (organisation_id in (select m.org_id from public.memberships m where m.role='admin' and m.user_id=(select auth.uid())))
  with check (organisation_id in (select m.org_id from public.memberships m where m.role='admin' and m.user_id=(select auth.uid())));

-- Fixed-window limits. Use a daily keyed hash bucket, never raw network addresses.
create table public.whatsapp_limits(
 organisation_id uuid not null references public.organisations,
 slot int not null check (slot between -1 and 65535),
 period timestamptz not null,
 attempts int not null,
 primary key (organisation_id,slot)
);
alter table public.whatsapp_limits enable row level security;
revoke all on public.whatsapp_limits from public,anon,authenticated;
grant select,insert,update on public.whatsapp_limits to service_role;

create function public.submit_whatsapp_lead(
 p_org uuid,p_number text,p_code text,p_report uuid,p_guest uuid,p_client int
) returns text language plpgsql security invoker set search_path='' set timezone='UTC' as $$
declare
  v_source text := 'Sample';
  v_slot int;
  v_start timestamptz := date_trunc('hour',now());
begin
  if p_client is null or p_client not between 0 and 65535 then return 'denied'; end if;
  foreach v_slot in array array[-1,p_client] loop
    insert into public.whatsapp_limits as l(organisation_id,slot,period,attempts)
      values(p_org,v_slot,v_start,1)
    on conflict(organisation_id,slot) do update set
      period=v_start,attempts=case when l.period=v_start then l.attempts+1 else 1 end
      where l.period<>v_start or l.attempts < (case when v_slot=-1 then 150 else 5 end);
    if not found then return 'limited'; end if;
  end loop;
  if p_report is not null then
    select case when r.synthetic then 'Synthetic' else 'Report' end into v_source
      from public.runs r join public.guest_sessions s on s.id=r.guest_id and s.org_id=r.org_id
      where r.id=p_report and r.org_id=p_org and r.guest_id=p_guest
        and s.expires_at>now() and r.expires_at>now() and r.status in ('complete','partial')
        and r.finding_count>3 for share of r,s;
    if not found then return 'denied'; end if;
  end if;
  insert into public.whatsapp_leads(organisation_id,whatsapp_number,country_code,report_id,source,consent_given)
    values(p_org,p_number,p_code,p_report,v_source,true)
    on conflict do nothing;
  if not found then return 'duplicate'; end if;
  return 'accepted';
end $$;
revoke all on function public.submit_whatsapp_lead(uuid,text,text,uuid,uuid,int) from public,anon,authenticated;
grant execute on function public.submit_whatsapp_lead(uuid,text,text,uuid,uuid,int) to service_role;
select cron.schedule('purge-expired-checker-guests','*/15 * * * *','delete from public.guest_sessions where expires_at <= now()');
COMMIT;
