-- Run once AFTER creating and confirming the Auth user in Dashboard.
-- Replace only the two quoted placeholders. Wrong UUIDs and existing memberships abort the transaction.
BEGIN;
do $$
declare
  account uuid := '<confirmed-auth-user-uuid>'::uuid;
  organisation_name text := '<organisation-name>';
  org uuid;
begin
  if btrim(organisation_name) in ('','<organisation-name>') then
    raise exception 'Set an organisation name first';
  end if;
  if not exists (select from auth.users where id=account and email_confirmed_at is not null) then
    raise exception 'Check the user UUID and confirm the account email';
  end if;
  if exists(select from public.memberships where user_id=account)
    or exists(select from public.organisations) then
    raise exception 'This script is for the first administrator on a fresh installation only';
  end if;
  insert into public.organisations(name) values (btrim(organisation_name)) returning id into org;
  insert into public.memberships(user_id,org_id,role) values(account,org,'admin');
end $$;
COMMIT;
