-- Optional: a phone alert (ntfy.sh) when a submission arrives. The alert carries only the kind and title.
-- 1. Install the free ntfy app and subscribe to YOUR_TOPIC (a long random name nobody else knows).
-- 2. Replace YOUR_TOPIC below with that name and run this in the Supabase SQL Editor.
--    Do not commit the real topic: anyone who knows it can read the alerts.
create extension if not exists pg_net with schema extensions;

create or replace function public.notify_submission() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  begin
    perform net.http_post(
      url := 'https://ntfy.sh',
      body := jsonb_build_object('topic', 'YOUR_TOPIC', 'title', 'Sacred Texts submission',
        'message', 'New ' || new.kind || ': ' || left(coalesce(new.payload->>'titleEnglish', ''), 80)),
      headers := '{"Content-Type":"application/json"}'::jsonb);
  exception when others then null;      -- an alert must never block a submission
  end;
  return new;
end $$;

drop trigger if exists submissions_notify on public.submissions;
create trigger submissions_notify after insert on public.submissions
  for each row execute function public.notify_submission();
