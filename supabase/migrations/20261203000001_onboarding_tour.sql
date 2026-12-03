-- Add onboarding_completed_at to profiles and a SECURITY DEFINER RPC so users
-- can mark the product tour as completed without granting an UPDATE policy on profiles.

alter table public.profiles
  add column onboarding_completed_at timestamptz;

create function public.complete_onboarding()
returns void
language sql
security definer
set search_path = public
as $$
  update public.profiles
  set onboarding_completed_at = coalesce(onboarding_completed_at, now())
  where user_id = (select auth.uid());
$$;

revoke execute on function public.complete_onboarding() from public, anon;
grant execute on function public.complete_onboarding() to authenticated;
