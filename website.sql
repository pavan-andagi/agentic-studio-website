-- The website's database: who may use it, their jobs, their files.
--
-- Supabase > SQL Editor > paste all of it > Run. Safe to run again. It
-- replaces jobs.sql and fix_grants.sql, and keeps the jobs already there.
--
-- Before the first run, make your own account: Authentication > Users >
-- Add user > Create new user. The first run lets in whoever has an
-- account at that moment, and lists them at the end.
--
-- To let somebody else in later:
--   insert into public.members (user_id)
--   select id from auth.users where email = 'them@example.com';
--
-- The website never reaches the pod. A person adds a row, and the pod
-- comes looking for it. Every row and every file belongs to one account,
-- and nobody can read anybody else's.

-- ----------------------------------------------------------- the jobs
create table if not exists public.jobs (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  kind           text not null,
  prompt         text,
  character      text,
  source_path    text,
  reference_path text,
  access_code    text,
  status         text not null default 'queued'
                 check (status in ('queued', 'running', 'done', 'failed')),
  claimed_at     timestamptz,
  claimed_by     text,
  result_path    text,
  result_text    text,
  error          text,
  error_detail   text,
  owner          uuid not null
);
alter table public.jobs
  add column if not exists options    jsonb not null default '{}'::jsonb,
  add column if not exists thumb_path text,     -- a small copy, for the library
  add column if not exists usd        numeric,  -- what it cost
  add column if not exists tries      int not null default 0,
  add column if not exists done_at    timestamptz;
alter table public.jobs alter column owner set default auth.uid();
alter table public.jobs drop constraint if exists jobs_kind_check;
alter table public.jobs add constraint jobs_kind_check
  check (kind in ('describe', 'swap', 'swapkeep', 'change', 'propose'));

create index if not exists jobs_queue on public.jobs (created_at)
  where status = 'queued';
create index if not exists jobs_mine on public.jobs (owner, created_at desc);

-- ------------------------------------------------------ who may use it
-- An account is not enough: the address of this project is public, so
-- anybody can make one. Work costs money, so it needs a row here.
create table if not exists public.members (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  active      boolean not null default true,
  daily_limit int not null default 40,        -- jobs in any 24 hours
  added_at    timestamptz not null default now()
);
insert into public.members (user_id)
  select id from auth.users
   where not exists (select 1 from public.members)
  on conflict do nothing;

-- One switch that stops all new work: accepting = false.
create table if not exists public.settings (
  id          int primary key default 1 check (id = 1),
  accepting   boolean not null default true
);
insert into public.settings (id) values (1) on conflict do nothing;

-- What the pod says about itself: when it was last awake, and which
-- picture models it has keys for, with their prices.
create table if not exists public.studio (
  id      int primary key default 1 check (id = 1),
  seen_at timestamptz,
  catalog jsonb not null default '{}'::jsonb
);
insert into public.studio (id) values (1) on conflict do nothing;

-- ---------------------------------------------------------- the rules
alter table public.jobs     enable row level security;
alter table public.members  enable row level security;
alter table public.settings enable row level security;
alter table public.studio   enable row level security;

-- The old way in: no account, one shared code. Closed.
drop policy if exists submit on public.jobs;
drop policy if exists mine on public.jobs;
drop policy if exists no_peeking on public.settings;
drop policy if exists put_upload on storage.objects;
drop policy if exists read_result on storage.objects;
drop function if exists public.code_ok(text);

-- Grants say who reaches a table at all, policies say which rows.
grant usage on schema public to authenticated, service_role;
revoke all on public.jobs, public.members, public.settings, public.studio
  from anon, authenticated;
grant all on public.jobs, public.members, public.settings, public.studio
  to service_role;

-- Column by column. Not readable: error_detail (it names commands and
-- paths on the pod). Not writable: status, results, cost, owner.
grant select (id, created_at, done_at, kind, prompt, options, status,
              source_path, reference_path, result_path, thumb_path,
              result_text, error, usd, owner)
  on public.jobs to authenticated;
grant insert (kind, prompt, options, source_path, reference_path)
  on public.jobs to authenticated;
grant delete on public.jobs to authenticated;
grant select on public.members, public.studio to authenticated;

create or replace function public.is_member()
returns boolean language sql security definer stable
set search_path = '' as $$
  select exists (select 1 from public.members
                  where user_id = (select auth.uid()) and active);
$$;

create or replace function public.may_queue()
returns boolean language sql security definer volatile
set search_path = '' as $$
  select exists (
    select 1 from public.members m
     where m.user_id = (select auth.uid()) and m.active
       and exists (select 1 from public.settings where id = 1 and accepting)
       and m.daily_limit > (
         select count(*) from public.jobs j
          where j.owner = m.user_id
            and j.created_at > now() - interval '24 hours'));
$$;
revoke all on function public.is_member() from public, anon;
revoke all on function public.may_queue() from public, anon;
grant execute on function public.is_member() to authenticated;
grant execute on function public.may_queue() to authenticated;

drop policy if exists jobs_read on public.jobs;
create policy jobs_read on public.jobs for select to authenticated
  using (owner = (select auth.uid()));

drop policy if exists jobs_add on public.jobs;
create policy jobs_add on public.jobs for insert to authenticated
  with check (
    owner = (select auth.uid()) and status = 'queued'
    and length(coalesce(prompt, '')) <= 8000
    and length(options::text) <= 2000
    -- only pictures out of their own folder
    and (source_path is null
         or source_path like (select auth.uid())::text || '/%')
    and (reference_path is null
         or reference_path like (select auth.uid())::text || '/%')
    and public.may_queue());

-- Taking back a job nobody has started yet.
drop policy if exists jobs_cancel on public.jobs;
create policy jobs_cancel on public.jobs for delete to authenticated
  using (owner = (select auth.uid()) and status = 'queued');

drop policy if exists members_self on public.members;
create policy members_self on public.members for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists studio_read on public.studio;
create policy studio_read on public.studio for select to authenticated
  using (public.is_member());

-- ------------------------------------------------- handing out the work
-- "for update skip locked": two pods never take the same row. A job left
-- running for half an hour belongs to a pod that died, and gets one more
-- go. Not more: every go is paid for.
create or replace function public.claim_job(worker text)
returns setof public.jobs language plpgsql security definer
set search_path = '' as $$
begin
  update public.jobs
     set status = case when tries < 2 then 'queued' else 'failed' end,
         error = case when tries < 2 then null
                 else 'The studio stopped twice while making this one.' end,
         claimed_by = null, claimed_at = null
   where status = 'running' and claimed_at < now() - interval '30 minutes';

  return query
  update public.jobs j
     set status = 'running', claimed_at = now(), claimed_by = worker,
         tries = j.tries + 1
   where j.id = (
     select q.id from public.jobs q
       join public.members m on m.user_id = q.owner and m.active
      where q.status = 'queued'
      order by q.created_at limit 1
      for update of q skip locked)
  returning j.*;
end;
$$;
revoke all on function public.claim_job(text) from public, anon, authenticated;
grant execute on function public.claim_job(text) to service_role;

-- ---------------------------------------------------------- the files
-- Both private. A file lives under its owner's id, and the website shows
-- it through a link that stops working after an hour.
insert into storage.buckets (id, name, public)
values ('uploads', 'uploads', false), ('results', 'results', false)
on conflict (id) do update set public = false;

drop policy if exists files_add on storage.objects;
create policy files_add on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads' and public.is_member()
              and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists files_read on storage.objects;
create policy files_read on storage.objects for select to authenticated
  using (bucket_id in ('uploads', 'results')
         and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ------------------------------------------- who is allowed in right now
select u.email as "may use the studio", m.daily_limit as "jobs a day"
  from public.members m join auth.users u on u.id = m.user_id
 where m.active;
