-- Perfil: banner, foto e mostruário de cada pessoa, e fundo dos álbuns.
-- Rode DEPOIS da 007, no SQL Editor do Supabase, de uma vez (tudo numa transação).
--
-- Fundos (banner, foto, mostruário e álbum) aceitam só valores da plataforma:
--   "#rrggbb"          → uma cor (seletor RGB)
--   "preset:<id>"      → um dos fundos prontos (lista em src/services/backgrounds.ts)
-- Não há envio de imagens.

begin;

create table if not exists public.user_profiles (
  user_id text primary key check (user_id ~ '^[0-9]{1,20}$'),
  -- null = fundo padrão
  banner text check (banner ~ '^(#[0-9a-fA-F]{6}|preset:[a-z0-9-]{1,40})$'),
  -- null = foto do Discord
  avatar text check (avatar ~ '^(#[0-9a-fA-F]{6}|preset:[a-z0-9-]{1,40})$'),
  -- Carta em exibição no mostruário (Display → Cards) e o fundo dela.
  showcase_card_id text check (showcase_card_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  showcase_background text check (showcase_background ~ '^(#[0-9a-fA-F]{6}|preset:[a-z0-9-]{1,40})$'),
  updated_at timestamptz not null default now()
);

alter table public.user_albums
  add column if not exists background text
  check (background ~ '^(#[0-9a-fA-F]{6}|preset:[a-z0-9-]{1,40})$');

alter table public.user_profiles enable row level security;
revoke all on public.user_profiles from anon, authenticated;
grant select, insert, update on public.user_profiles to service_role;

commit;
