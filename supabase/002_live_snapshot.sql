-- Run once in Supabase SQL Editor
alter table public.posts add column if not exists live_snapshot jsonb;

create or replace function public.clear_live_snapshot() returns trigger language plpgsql as $$
begin
  if new.status = 'published' then new.live_snapshot := null; end if;
  return new;
end $$;

drop trigger if exists posts_clear_live_snapshot on public.posts;
create trigger posts_clear_live_snapshot before update on public.posts
  for each row execute function public.clear_live_snapshot();
