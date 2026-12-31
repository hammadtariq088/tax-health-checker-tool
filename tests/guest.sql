-- Offline regression tests only. No client documents or real taxpayer records.
begin;
insert into auth.users(id) values('00000000-0000-0000-0000-000000000010');
insert into public.organisations(id,name) values
 ('11000000-0000-0000-0000-000000000010','Guest test A'),
 ('11000000-0000-0000-0000-000000000011','Guest test B');
insert into public.memberships(user_id,org_id,role) values
 ('00000000-0000-0000-0000-000000000010','11000000-0000-0000-0000-000000000010','admin');
insert into public.settings(org_id,year,min_score,enabled) values
 ('11000000-0000-0000-0000-000000000010',2099,0.9,true),
 ('11000000-0000-0000-0000-000000000011',2099,0.9,true);

set local role service_role;
do $$
declare
  u uuid := '00000000-0000-0000-0000-000000000010';
  o uuid := '11000000-0000-0000-0000-000000000010';
  other_org uuid := '11000000-0000-0000-0000-000000000011';
  visitor uuid := public.guest_session(o,repeat('a',64),25);
  stranger uuid := public.guest_session(o,repeat('b',64),25);
  v uuid := gen_random_uuid();
  c uuid := gen_random_uuid();
  r uuid := gen_random_uuid();
  report uuid := gen_random_uuid();
  sample extensions.vector := array_fill(1,array[1536])::extensions.vector;
  evidence jsonb;
  browser text;
begin
  foreach browser in array array['anon','authenticated'] loop
    if has_table_privilege(browser,'public.guest_sessions','select')
      or has_table_privilege(browser,'public.guest_limits','update')
      or has_function_privilege(browser,'public.guest_session(uuid,text,int)','execute')
      or has_function_privilege(browser,'public.reserve_guest_usage(uuid,uuid,int,int)','execute')
      or has_function_privilege(browser,'public.match_guest_chunks(uuid,uuid,int,text,extensions.vector,int)','execute')
      or has_function_privilege(browser,'public.publish_guest_run(uuid,uuid,int,uuid[],text,float8,jsonb)','execute')
      then raise exception 'Guest capability exposed'; end if;
  end loop;
  if visitor is null or stranger is null or visitor=stranger
    or public.guest_session(o,repeat('a',64),0) is distinct from visitor
    or public.guest_session(other_org,repeat('a',64),0) is not null
    or public.guest_session(o,repeat('c',64),0) is not null then
    raise exception 'Invalid guest session resolution';
  end if;
  for i in 1..10 loop
    if not public.reserve_guest_usage(visitor,o,0,1) then raise exception 'Scan denied'; end if;
  end loop;
  if public.reserve_guest_usage(visitor,o,0,1)
    or public.reserve_guest_usage(visitor,other_org,1,0)
    or not public.reserve_guest_usage(stranger,o,0,1)
    or not public.reserve_guest_usage(visitor,o,200000,0)
    then raise exception 'Invalid budget'; end if;
  if public.reserve_guest_usage(visitor,o,1,0) then raise exception 'Guest budget exceeded'; end if;
  update public.guest_limits set sessions=100,requests=100,units=2000000 where org_id=o;
  if public.guest_session(o,repeat('d',64),25) is not null
    or public.reserve_guest_usage(stranger,o,0,1) or public.reserve_guest_usage(stranger,o,1,0)
    then raise exception 'Shared budget exceeded'; end if;

  insert into public.versions(id,org_id,actor_id,year,path,title,status,model,fingerprint)
    values(v,o,u,2099,o||'/guest.pdf','Synthetic','processing','mock','a');
  insert into public.chunks(id,version_id,location,text,fingerprint,embedding)
    values(c,v,'Block 1','Synthetic','b',sample);
  update public.versions set status='ready' where id=v;
  update public.versions set status='approved' where id=v;
  insert into public.rules(id,org_id,year,actor_id,title,field,operator,threshold,severity,query,chunk_id,approved)
    values(r,o,2099,u,'Synthetic','Widget','gt','1','Low','Synthetic',c,true);
  if not exists(select from public.match_guest_chunks(visitor,o,2099,'mock',sample,5))
    or exists(select from public.match_guest_chunks(visitor,other_org,2099,'mock',sample,5))
    or exists(select from public.match_guest_chunks(gen_random_uuid(),o,2099,'mock',sample,5))
    then raise exception 'Unexpected guest search results'; end if;
  begin
    insert into public.runs(org_id,user_id,guest_id,year) values(o,u,visitor,2099);
    raise exception 'Mixed owner report';
  exception when check_violation then null; end;
  begin
    insert into public.runs(org_id,guest_id,year) values(other_org,visitor,2099);
    raise exception 'Cross-organisation guest report';
  exception when foreign_key_violation then null; end;
  insert into public.runs(id,org_id,guest_id,year,created_at)
    values(report,o,visitor,2099,clock_timestamp());
  evidence:=jsonb_build_array(jsonb_build_object('checkId',r,'status','verified','title','Synthetic',
    'severity','Low','versionId',v,'chunkId',c,'location','Block 1'));
  if public.publish_guest_run(stranger,report,1,array[r],'mock',0.9,evidence)
    or public.publish_guest_run(visitor,report,1,array[r],'mock',0.9,jsonb_set(evidence,'{0,location}','"Block 2"'))
    or public.publish_guest_run(visitor,report,0,array[r],'mock',0.9,'[]')
    then raise exception 'Unverified publication allowed'; end if;
  if not public.publish_guest_run(visitor,report,1,array[r],'mock',0.9,evidence)
    then raise exception 'Guest publication failed'; end if;
  insert into public.runs(org_id,guest_id,year,created_at)
    values(o,visitor,2099,clock_timestamp()) returning id into report;
  update public.versions set status='archived' where id=v;
  if public.publish_guest_run(visitor,report,1,array[r],'mock',0.9,evidence)
    or exists(select from public.match_guest_chunks(visitor,o,2099,'mock',sample,5))
    then raise exception 'Stale sources still eligible'; end if;
  update public.guest_sessions set expires_at=now()-interval '1 second' where id=visitor;
  if public.guest_session(o,repeat('a',64),0) is not null
    or public.guest_session(o,repeat('a',64),25) is not null
    then raise exception 'Expired guest session reused'; end if;
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000010"}';
do $$
begin
  if exists(select from public.runs where guest_id is not null) or exists(select from public.findings)
    then raise exception 'Guest report visible to admin'; end if;
end $$;
reset role;
rollback;
