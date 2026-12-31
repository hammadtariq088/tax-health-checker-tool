begin;
insert into auth.users(id) values('10000000-0000-4000-8000-000000000006');
insert into public.organisations(id,name) values('10000000-0000-4000-8000-000000000007','Synthetic');
insert into public.memberships(user_id,org_id,role) values('10000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000007','admin');
set local role service_role;
do $$
declare
  u uuid:='10000000-0000-4000-8000-000000000006';
  o uuid:='10000000-0000-4000-8000-000000000007';
  v uuid:=gen_random_uuid();
  c uuid:=gen_random_uuid();
  t timestamptz;
  q text:='Widget > 1. Severity: Low';
begin
  insert into public.versions(id,org_id,actor_id,path,byte_size,title) values (v,o,u,o||'/example.pdf',124,'example.pdf');
  update public.versions set status='processing',model='synthetic-v1' where id=v returning updated_at into t;
  insert into public.settings(org_id,year,min_score,enabled) values(o,2099,0.8,true);
  insert into public.chunks(id,version_id,location,text,fingerprint,embedding)
    values(c,v,'Page 1',q,'b',array_fill(1,array[1536])::extensions.vector);
  if not public.finish_guidance_index(u,o,v,t,2099,'test',jsonb_build_array(jsonb_build_object(
    'title','Widget','field','Widget','operator','gt','threshold','1','severity','Low','query',q,'chunk_id',c))) then
    raise exception 'Indexing failed';
  end if;
  if exists(select from public.rules where chunk_id=c and approved) then raise exception 'Unapproved retrieval';end if;
  update public.versions set status='approved' where id=v;
  if not exists(select from public.rules where chunk_id=c and approved) then raise exception 'Missing checks';end if;
  insert into public.versions(org_id,actor_id,path,title,previous_id) values (o,u,o||'/new.pdf','new.pdf',v);
  if exists(select from public.rules where chunk_id=c and approved) then raise exception 'Stale checks';end if;
end $$;
rollback;
