-- Add tours_seen to profiles and a SECURITY DEFINER RPC so users can mark
-- a specific product tour as seen without granting an UPDATE policy on profiles.

alter table public.profiles
  add column tours_seen text[] not null default '{}';

create function public.mark_tour_seen(p_tour text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_tour not in ('dashboard', 'my-learning', 'add-certificate', 'add-learning', 'my-skills') then
    raise exception 'unknown tour %', p_tour using errcode = '22023';
  end if;

  update public.profiles
  set tours_seen = array_append(tours_seen, p_tour)
  where user_id = (select auth.uid())
    and not (p_tour = any(tours_seen));
end;
$$;

revoke execute on function public.mark_tour_seen(text) from public, anon;
grant execute on function public.mark_tour_seen(text) to authenticated;
