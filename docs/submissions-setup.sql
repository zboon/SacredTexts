-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Creates what the "Add yours" forms (submit.js) write to.
--   * Anyone (the public anon key) can ADD a submission. Nobody can read, change or delete
--     rows with that key.
--   * The reviewer reads and decides on them through two functions that check a passphrase
--     kept in the database as a salted hash. Set your own passphrase in the last step.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.submissions (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind       text  not null check (kind in ('qasida','biography','turuq')),
  status     text  not null default 'pending' check (status in ('pending','approved','rejected')),
  payload    jsonb not null check (pg_column_size(payload) < 60000),
  contact    text  check (char_length(contact) <= 120),
  device     text  check (char_length(device) <= 40)
);
alter table public.submissions enable row level security;

drop policy if exists "anyone can submit" on public.submissions;
create policy "anyone can submit" on public.submissions for insert to anon, authenticated
  with check (status = 'pending');
grant insert on public.submissions to anon, authenticated;
-- No select, update or delete policy on purpose.

create table if not exists public.reviewer_secret (
  id   int primary key default 1 check (id = 1),
  hash text not null
);
alter table public.reviewer_secret enable row level security;   -- no policies, no grants: unreadable

create or replace function public.set_reviewer_passphrase(p text) returns void
language sql security definer set search_path = public, extensions as $$
  insert into reviewer_secret (id, hash) values (1, crypt(p, gen_salt('bf')))
  on conflict (id) do update set hash = excluded.hash
$$;
revoke all on function public.set_reviewer_passphrase(text) from public, anon, authenticated;

create or replace function public.review_list(p text) returns setof public.submissions
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from reviewer_secret where hash = crypt(p, hash)) then
    perform pg_sleep(1); raise exception 'wrong passphrase';
  end if;
  return query select * from submissions order by created_at desc limit 200;
end $$;

create or replace function public.review_set(p text, sid bigint, new_status text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from reviewer_secret where hash = crypt(p, hash)) then
    perform pg_sleep(1); raise exception 'wrong passphrase';
  end if;
  if new_status not in ('pending','approved','rejected') then raise exception 'bad status'; end if;
  update submissions set status = new_status where id = sid;
end $$;

grant execute on function public.review_list(text), public.review_set(text, bigint, text) to anon, authenticated;

-- Last step: choose your passphrase (long, not used elsewhere), then run this line on its own:
--   select public.set_reviewer_passphrase('choose a long passphrase here');

-- ---------------------------------------------------------------------------
-- Review from a Claude session. These two do the same as review_list / review_set but read the
-- passphrase from a request header (x-reviewer-secret) instead of an argument, so a session can
-- hold the passphrase as a saved secret and never put it in a command or a chat.
create or replace function public.review_list_h() returns setof public.submissions
language plpgsql security definer set search_path = public, extensions as $$
declare p text := coalesce(current_setting('request.headers', true)::json ->> 'x-reviewer-secret', '');
begin
  if not exists (select 1 from reviewer_secret where hash = crypt(p, hash)) then
    perform pg_sleep(1); raise exception 'wrong passphrase';
  end if;
  return query select * from submissions order by created_at desc limit 200;
end $$;

create or replace function public.review_set_h(sid bigint, new_status text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare p text := coalesce(current_setting('request.headers', true)::json ->> 'x-reviewer-secret', '');
begin
  if not exists (select 1 from reviewer_secret where hash = crypt(p, hash)) then
    perform pg_sleep(1); raise exception 'wrong passphrase';
  end if;
  if new_status not in ('pending','approved','rejected') then raise exception 'bad status'; end if;
  update submissions set status = new_status where id = sid;
end $$;

grant execute on function public.review_list_h(), public.review_set_h(bigint, text) to anon, authenticated;
