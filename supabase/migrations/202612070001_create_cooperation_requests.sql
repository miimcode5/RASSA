create table if not exists public.cooperation_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  first_name text not null,
  last_name text not null,
  phone_number text not null,
  email text not null,
  privacy_consented_at timestamptz not null default now(),
  features text[] not null default '{}',
  budget text,
  project_detail text not null,
  notification_status text not null default 'pending'
    check (notification_status in ('pending', 'sent', 'failed')),
  notification_error text
);

create index if not exists cooperation_requests_created_at_idx
  on public.cooperation_requests (created_at desc);

alter table public.cooperation_requests enable row level security;
revoke all on table public.cooperation_requests from anon, authenticated;

create table if not exists public.cooperation_rate_limits (
  fingerprint text primary key,
  window_started_at timestamptz not null,
  hits integer not null check (hits > 0)
);

alter table public.cooperation_rate_limits enable row level security;
revoke all on table public.cooperation_rate_limits from anon, authenticated;

create or replace function public.consume_cooperation_rate_limit(
  p_fingerprint text,
  p_window_seconds integer default 3600,
  p_max_hits integer default 5
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_hits integer;
begin
  if p_fingerprint is null or length(p_fingerprint) <> 64
     or p_window_seconds < 60 or p_max_hits < 1 then
    return false;
  end if;

  insert into public.cooperation_rate_limits (fingerprint, window_started_at, hits)
  values (p_fingerprint, now(), 1)
  on conflict (fingerprint) do update
  set window_started_at = case
        when public.cooperation_rate_limits.window_started_at < now() - make_interval(secs => p_window_seconds)
          then now()
        else public.cooperation_rate_limits.window_started_at
      end,
      hits = case
        when public.cooperation_rate_limits.window_started_at < now() - make_interval(secs => p_window_seconds)
          then 1
        else public.cooperation_rate_limits.hits + 1
      end
  returning hits into current_hits;

  delete from public.cooperation_rate_limits
  where window_started_at < now() - interval '2 days';

  return current_hits <= p_max_hits;
end;
$$;

revoke all on function public.consume_cooperation_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_cooperation_rate_limit(text, integer, integer) to service_role;

grant all on table public.cooperation_requests to service_role;
grant all on table public.cooperation_rate_limits to service_role;
