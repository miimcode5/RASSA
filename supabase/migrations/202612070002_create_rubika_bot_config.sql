create table if not exists public.rubika_bot_config (
  id smallint primary key default 1 check (id = 1),
  token_cipher text not null,
  chat_id_cipher text not null,
  updated_at timestamptz not null default now()
);

alter table public.rubika_bot_config enable row level security;
revoke all on table public.rubika_bot_config from anon, authenticated;
grant all on table public.rubika_bot_config to service_role;
