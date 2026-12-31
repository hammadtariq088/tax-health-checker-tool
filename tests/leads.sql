begin;
insert into public.organisations(id,name) values
 ('00000000-0000-4000-8000-000000000071','Synthetic leads'),
 ('00000000-0000-4000-8000-000000000072','Other group');
insert into auth.users(id) select ('00000000-0000-4000-8000-00000000007'||n)::uuid from generate_series(3,5)n;
insert into public.memberships(user_id,org_id,role) values
 ('00000000-0000-4000-8000-000000000073','00000000-0000-4000-8000-000000000071','admin'),
 ('00000000-0000-4000-8000-000000000074','00000000-0000-4000-8000-000000000071','member'),
 ('00000000-0000-4000-8000-000000000075','00000000-0000-4000-8000-000000000072','admin');
insert into public.settings(org_id,year,min_score,enabled) values('00000000-0000-4000-8000-000000000071',2099,0.9,true);

set local role service_role;
do $$
declare
 org uuid:='00000000-0000-4000-8000-000000000071';
 visitor uuid:=public.guest_session(org,repeat('c',64),24);
 report uuid;
 num text:='+12025550154';
begin
 insert into public.runs(org_id,guest_id,year,status,finding_count,checked,total)
 values(org,visitor,2099,'complete',4,4,4) returning id into report;
 if public.submit_whatsapp_lead(org,num,'+1',report,gen_random_uuid(),7)<>'denied' then raise exception 'Accepted another guest'; end if;
 if public.submit_whatsapp_lead(org,num,'+1',report,visitor,7)<>'accepted' then raise exception 'Owner submit failed'; end if;
 if public.submit_whatsapp_lead(org,num,'+1',report,visitor,7)<>'duplicate' then raise exception 'Lead duplicated'; end if;
 if public.submit_whatsapp_lead(org,num,'+1',null,null,7)<>'accepted' then raise exception 'Sample submit failed'; end if;
 if public.submit_whatsapp_lead(org,num,'+1',null,null,7)<>'duplicate' then raise exception 'Sample duplicated'; end if;
 if public.submit_whatsapp_lead(org,num,'+1',null,null,7)<>'limited' then raise exception 'Spam limit missing'; end if;
 if not exists(select from public.whatsapp_leads where report_id=report and source='Synthetic' and consent_given and status='New') then raise exception 'Missing stored consent or source';end if;
 update public.runs set expires_at=now()-interval '1 minute' where id=report;
 if public.submit_whatsapp_lead(org,num,'+1',report,visitor,8)<>'denied' then raise exception 'Accepted expired report'; end if;
 delete from public.runs where id=report;
 if exists(select from public.whatsapp_leads where report_id is not null) then raise exception 'Stale report link';end if;
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000074"}';
do $$
begin
 if exists(select from public.whatsapp_leads)
    or has_function_privilege('authenticated','public.submit_whatsapp_lead(uuid,text,text,uuid,uuid,int)','execute')
    or has_table_privilege('anon','public.whatsapp_leads','select')
    or has_table_privilege('authenticated','public.whatsapp_leads','insert')
    then raise exception 'Lead access leaked'; end if;
end $$;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000075"}';
do $$ begin if exists(select from public.whatsapp_leads) then raise exception 'Cross-org exposure'; end if; end $$;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000073"}';
do $$ begin
 if (select count(*) from public.whatsapp_leads)<>2 then raise exception 'Admin unable to read'; end if;
 update public.whatsapp_leads set status='Contacted' where source='Sample';
 if not exists(select from public.whatsapp_leads where status='Contacted') then raise exception 'Could not update status';end if;
 delete from public.whatsapp_leads where status='Contacted';
 if (select count(*) from public.whatsapp_leads)<>1 then raise exception 'Could not delete';end if;
end $$;
reset role;
rollback;
