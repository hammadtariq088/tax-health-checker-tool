-- Run via "npx supabase test db" against an ephemeral local stack only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

insert into auth.users(id) select ('00000000-0000-0000-0000-00000000000'||n)::uuid from generate_series(1,3) n;
insert into public.organisations(id,name) values
 ('10000000-0000-0000-0000-000000000001','Synthetic A'),
 ('10000000-0000-0000-0000-000000000002','Synthetic B');
insert into public.memberships(user_id,org_id,role) values
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','admin'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','member'),
 ('00000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002','admin');
insert into public.settings(org_id,year,min_score,enabled) select id,2099,0.9,true from public.organisations
where id in ('10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002');
set local role service_role;
insert into public.versions(id,org_id,actor_id,year,path,title,status,model,fingerprint)
select user_id,org_id,user_id,2099,org_id||'/sample.pdf','Synthetic','processing','mock','a'
from public.memberships where role='admin' and user_id in
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003');
insert into public.chunks(id,version_id,location,text,fingerprint,embedding)
select id,id,'Block 1','Synthetic','b',array_fill(1,array[1536])::extensions.vector
from public.versions where id in ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003');
update public.versions set status='ready' where id in
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003');
insert into public.runs(id,org_id,user_id,year,status)
values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',2099,'complete');
insert into public.findings(run_id,position,payload)
select '20000000-0000-0000-0000-000000000001',n,'{"status":"verified"}' from generate_series(1,4)n;
reset role;
insert into storage.objects(bucket_id,name) select 'guidance',path from public.versions
where id in ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002"}';
do $$
begin
  if (select count(*) from public.memberships)<>1 or (select count(*) from public.runs)<>1
    or (select count(*) from public.findings)<>3 or exists(select from public.findings where position>3)
    or exists(select from public.chunks) or exists(select from public.versions)
    or exists(select from storage.objects where bucket_id='guidance')
    or has_function_privilege('authenticated','public.match_chunks(uuid,uuid,int,text,extensions.vector,int)','execute')
    or has_function_privilege('anon','public.match_chunks(uuid,uuid,int,text,extensions.vector,int)','execute') then
    raise exception 'Member isolation failed';
  end if;
  begin
    update public.memberships set role='admin';
    raise exception 'Role escalation allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select pass('Member sees only own report preview and cannot self-promote or search directly');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001"}';
do $$
begin
  if (select count(*) from public.versions)<>1 or (select count(*) from public.chunks)<>1
    or (select count(*) from storage.objects where bucket_id='guidance')<>1
    or exists(select from public.runs) or exists(select from public.findings) then
    raise exception 'Admin access crossed scope';
  end if;
end $$;
reset role;
select pass('Admin sees own organisation guidance only and no other owner reports');

set local role service_role;
do $$
declare
  member_id uuid:='00000000-0000-0000-0000-000000000002';
  scope_a uuid:='10000000-0000-0000-0000-000000000001';
  scope_b uuid:='10000000-0000-0000-0000-000000000002';
  v extensions.vector:=array_fill(1,array[1536])::extensions.vector;
begin
  if exists (select from public.match_chunks(member_id,scope_a,2099,'mock',v,5)) then
    raise exception 'Unapproved document retrieved';
  end if;
  update public.versions set status='approved' where id in
    ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003');
  if (select count(*) from public.match_chunks(member_id,scope_a,2099,'mock',v,5))<>1
     or exists (select from public.match_chunks(member_id,scope_b,2099,'mock',v,5))
     or exists (select from public.match_chunks(member_id,scope_a,2098,'mock',v,5))
     or exists (select from public.match_chunks(member_id,scope_a,2099,'other',v,5))
     or exists (select from public.match_chunks(member_id,scope_a,2099,'mock',array_fill(-1,array[1536])::extensions.vector,5))
    then raise exception 'Search returned unexpected scope'; end if;
  insert into public.rules(org_id,year,actor_id,title,field,operator,threshold,severity,query,chunk_id,approved)
    values(scope_a,2099,'00000000-0000-0000-0000-000000000001','Synthetic','A','gt','1','Low','Synthetic',
           '00000000-0000-0000-0000-000000000001',true);
  insert into public.versions(org_id,actor_id,year,path,title,previous_id)
    values(scope_a,'00000000-0000-0000-0000-000000000001',2099,scope_a||'/next.pdf','Replacement',
    '00000000-0000-0000-0000-000000000001');
  if exists(select from public.match_chunks(member_id,scope_a,2099,'mock',v,5))
    or exists(select from public.rules where org_id=scope_a and approved)
    or not exists(select from public.indexing_jobs where version_id='00000000-0000-0000-0000-000000000001' and status='ready')
    then raise exception 'Withdrawal or indexing state incorrect'; end if;
  delete from public.versions where id='00000000-0000-0000-0000-000000000001';
  if exists(select from public.chunks where version_id='00000000-0000-0000-0000-000000000001')
    or exists(select from public.rules where org_id=scope_a) then raise exception 'Source cascade failed'; end if;
end $$;
reset role;
select pass('Search respects approval, organisation, year, threshold, model and withdrawal');

set local role service_role;
do $$
declare
  u uuid := '00000000-0000-0000-0000-000000000002';
begin
  for i in 1..10 loop
    if not public.reserve_usage(u,1,20,1) then raise exception 'Unexpected rate limit'; end if;
  end loop;
  if public.reserve_usage(u,0,20,1) then raise exception 'Exceeded runs'; end if;
  if not public.reserve_usage(u,10,20,0) then raise exception 'Token reservation failed'; end if;
  if public.reserve_usage(u,1,20,0) then raise exception 'Exceeded daily limit'; end if;
end $$;
update public.runs set expires_at=now()-interval '1 minute' where id='20000000-0000-0000-0000-000000000001';
reset role;
select pass('Token and hourly run reservations enforce distinct limits');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002"}';
do $$
begin
  if exists(select from public.runs) or exists(select from public.findings)
    then raise exception 'Expired run visible'; end if;
end $$;
reset role;
delete from public.runs where id='20000000-0000-0000-0000-000000000001';
do $$
begin
  if exists(select from public.findings where run_id='20000000-0000-0000-0000-000000000001')
    then raise exception 'Finding not purged'; end if;
end $$;
select pass('Expired runs hidden before purge, findings cascade on deletion');
select * from finish();
rollback;
