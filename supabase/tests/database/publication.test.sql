begin;
create extension if not exists pgtap with schema extensions;
select plan(1);
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001');
insert into public.organisations(id,name) values ('10000000-0000-0000-0000-000000000001','Synthetic');
insert into public.memberships(user_id,org_id,role) values
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','admin');
insert into public.settings(org_id,year,min_score,enabled) select id,2099,0.9,true from public.organisations where id='10000000-0000-0000-0000-000000000001';
set local role service_role;
do $$
declare
  u uuid:='00000000-0000-0000-0000-000000000001';
  o uuid:='10000000-0000-0000-0000-000000000001';
  v uuid:=gen_random_uuid();
  c uuid:=gen_random_uuid();
  r uuid:=gen_random_uuid();
  run uuid:=gen_random_uuid();
  f jsonb;
begin
  insert into public.versions(id,org_id,actor_id,year,path,title,status,model,fingerprint)
  values(v,o,u,2099,o||'/sample.pdf','Synthetic','processing','mock','a');
  insert into public.chunks(id,version_id,location,text,fingerprint,embedding)
  values(c,v,'Block 1','Synthetic','b',array_fill(1,array[1536])::extensions.vector);
  update public.versions set status='ready' where id=v;
  update public.versions set status='approved' where id=v;
  insert into public.rules(id,org_id,year,actor_id,title,field,operator,threshold,severity,query,chunk_id)
    values(r,o,2099,u,'Synthetic','A','gt','1','Low','Synthetic',c);
  update public.rules set approved=true where id=r;
  begin
    update public.rules set threshold='2' where id=r;
    raise exception 'Approved rule edited';
  exception when raise_exception then
    if sqlerrm <> 'Save changes as draft before approval' then raise; end if;
  end;
  insert into public.runs(id,org_id,user_id,year,created_at) values(run,o,u,2099,clock_timestamp());
  f:=jsonb_build_array(jsonb_build_object('checkId',r,'status','verified','title','Synthetic','severity','Low','versionId',v,'chunkId',c,'location','Block 1'));
  if public.publish_run(u,run,1,array[r],'mock',0.9,jsonb_set(f,'{0,location}','"Block 2"')) then raise exception 'Invalid citation accepted'; end if;
  if not public.publish_run(u,run,1,array[r],'mock',0.9,f) then raise exception 'Valid finding rejected'; end if;
  if public.publish_run(u,run,1,array[r],'mock',0.9,f) then raise exception 'Repeated publish'; end if;
end $$;
reset role;
select pass('Immutable approved rules and atomic publication enforce exact source and single completion');
select * from finish();
rollback;
