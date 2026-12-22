-- Sonaria Collector · schema do Supabase
-- Execute este arquivo no SQL Editor de um projeto NOVO.
-- Projeto que já existe? Rode as migrações de supabase/migrations/ que ainda não rodou.
--
-- O banco guarda só:
--   • imagens das cartas (Storage, bucket "cards");
--   • dados dos usuários (cartas obtidas e aberturas de pacote).
-- O catálogo (nome, raridade, arte) fica em catalog/cards.json no projeto.

-- Bucket PRIVADO com as artes e máscaras holográficas (proteção das artes dos artistas).
-- Só o servidor do bot, com a chave service_role, lê as imagens; o site e o Discord as
-- recebem pelo próprio bot, nunca por um link direto do Supabase.
insert into storage.buckets (id, name, public)
values ('cards', 'cards', false)
on conflict (id) do update set public = false;

-- Cartas que cada pessoa possui: uma linha por pessoa + carta, com a quantidade.
-- A coleção é a mesma em todos os servidores. display_name, user_name, guild_id e
-- guild_name são só para consulta: o apelido/servidor de onde a carta veio por último.
create table if not exists public.user_cards (
  user_id text not null check (user_id ~ '^[0-9]{1,20}$'),
  display_name text,
  card_id text not null check (card_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  card_count integer not null default 1 check (card_count >= 1),
  user_name text,
  guild_id text check (guild_id ~ '^[0-9]{1,20}$'),
  guild_name text,
  first_obtained_at timestamptz not null default now(),
  last_obtained_at timestamptz not null default now(),
  primary key (user_id, card_id)
);

-- Uma linha por pessoa: nomes e o dia do último pacote (garante 1 pacote por dia).
create table if not exists public.user_daily_pack (
  user_id text primary key check (user_id ~ '^[0-9]{1,20}$'),
  user_name text,
  display_name text,
  last_pack_day date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_cards enable row level security;
alter table public.user_daily_pack enable row level security;

-- Somente o servidor do bot, com a chave service_role, acessa essas tabelas.
revoke all on public.user_cards from anon, authenticated;
revoke all on public.user_daily_pack from anon, authenticated;
grant select, insert, update on public.user_cards, public.user_daily_pack to service_role;

-- Registra o pacote do dia e as 3 cartas sorteadas pelo bot numa única transação.
-- Falha (e não consome o pacote) se a pessoa já abriu hoje.
-- Carta repetida soma +1 em card_count (a data da primeira fica guardada).
create or replace function public.claim_daily_pack(
  p_user_id text,
  p_timezone text,
  p_card_ids text[],
  p_user_name text default null,
  p_display_name text default null,
  p_guild_id text default null,
  p_guild_name text default null
)
returns date
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claim_day date;
  v_user_name text := nullif(left(trim(p_user_name), 100), '');
  v_display_name text := nullif(left(trim(p_display_name), 100), '');
  v_guild_name text := nullif(left(trim(p_guild_name), 100), '');
begin
  if p_user_id is null or p_user_id !~ '^[0-9]{1,20}$' then
    raise exception using errcode = '22023', message = 'INVALID_DISCORD_USER_ID';
  end if;

  if p_guild_id is not null and p_guild_id !~ '^[0-9]{1,20}$' then
    raise exception using errcode = '22023', message = 'INVALID_GUILD_ID';
  end if;

  if p_timezone is null or length(p_timezone) > 64 then
    raise exception using errcode = '22023', message = 'INVALID_TIMEZONE';
  end if;

  if p_card_ids is null
     or cardinality(p_card_ids) <> 3
     or (select count(distinct id) from unnest(p_card_ids) as id) <> 3
     or exists (select 1 from unnest(p_card_ids) as id where id !~ '^[a-z0-9][a-z0-9_-]{0,63}$') then
    raise exception using errcode = '22023', message = 'INVALID_CARD_IDS';
  end if;

  -- Serializa aberturas da mesma pessoa (ex.: duplo clique perto da meia-noite).
  perform pg_advisory_xact_lock(0, hashtext(p_user_id));

  v_claim_day := (now() at time zone p_timezone)::date;

  -- Cria a pessoa ou marca o pacote de hoje. Se ela já abriu hoje, nada muda
  -- (o "where" barra) e o pacote é recusado.
  insert into public.user_daily_pack as u (user_id, user_name, display_name, last_pack_day)
  values (p_user_id, v_user_name, v_display_name, v_claim_day)
  on conflict (user_id) do update
    set last_pack_day = excluded.last_pack_day,
        user_name = coalesce(excluded.user_name, u.user_name),
        display_name = coalesce(excluded.display_name, u.display_name),
        updated_at = now()
    where u.last_pack_day is null or u.last_pack_day < excluded.last_pack_day;

  if not found then
    raise exception using errcode = 'P0001', message = 'PACK_ALREADY_OPENED';
  end if;

  insert into public.user_cards as owned
    (user_id, display_name, card_id, card_count, user_name, guild_id, guild_name)
  select p_user_id, v_display_name, id, 1, v_user_name, p_guild_id, v_guild_name
    from unnest(p_card_ids) as id
  on conflict (user_id, card_id) do update
    set card_count = owned.card_count + 1,
        last_obtained_at = now(),
        guild_id = coalesce(excluded.guild_id, owned.guild_id),
        guild_name = case when excluded.guild_id is null then owned.guild_name else excluded.guild_name end;

  -- Mantém nome e apelido atualizados em todas as cartas da pessoa.
  update public.user_cards
     set user_name = coalesce(v_user_name, user_name),
         display_name = coalesce(v_display_name, display_name)
   where user_id = p_user_id
     and (user_name is distinct from coalesce(v_user_name, user_name)
          or display_name is distinct from coalesce(v_display_name, display_name));

  return v_claim_day;
end;
$$;

revoke all on function public.claim_daily_pack(text, text, text[], text, text, text, text) from public, anon, authenticated;
grant execute on function public.claim_daily_pack(text, text, text[], text, text, text, text) to service_role;

-- Favoritos -------------------------------------------------------------------

create table if not exists public.user_favorites (
  user_id text not null check (user_id ~ '^[0-9]{1,20}$'),
  card_id text not null check (card_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, card_id)
);

-- Contar por carta precisa de um índice começando por card_id.
create index if not exists user_favorites_card_id_idx on public.user_favorites (card_id);

create or replace view public.card_favorite_counts
with (security_invoker = true) as
  select card_id, count(*)::integer as favorites
    from public.user_favorites
   group by card_id;

create or replace function public.toggle_favorite(p_user_id text, p_card_id text)
returns table (favorited boolean, favorites integer)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null or p_user_id !~ '^[0-9]{1,20}$' then
    raise exception using errcode = '22023', message = 'INVALID_DISCORD_USER_ID';
  end if;
  if p_card_id is null or p_card_id !~ '^[a-z0-9][a-z0-9_-]{0,63}$' then
    raise exception using errcode = '22023', message = 'INVALID_CARD_ID';
  end if;

  delete from public.user_favorites as f
   where f.user_id = p_user_id and f.card_id = p_card_id;

  if found then
    favorited := false;
  else
    -- Só dá para favoritar cartas que a pessoa tem.
    if not exists (
      select 1 from public.user_cards as c
       where c.user_id = p_user_id and c.card_id = p_card_id
    ) then
      raise exception using errcode = 'P0001', message = 'CARD_NOT_OWNED';
    end if;

    insert into public.user_favorites (user_id, card_id)
    values (p_user_id, p_card_id)
    on conflict do nothing;
    favorited := true;
  end if;

  select count(*)::integer into favorites
    from public.user_favorites as f
   where f.card_id = p_card_id;

  return next;
end;
$$;

-- Álbuns ----------------------------------------------------------------------

-- layout: { "<id da carta ou #vaga>": { "x": 0-100, "y": 0-75, "w": 4-60, "z": 0-999 } }
-- (x, y e w em % da largura da página do álbum, então funciona em qualquer tela).
create table if not exists public.user_albums (
  user_id text not null check (user_id ~ '^[0-9]{1,20}$'),
  album_id text not null check (album_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  layout jsonb not null default '{}'::jsonb check (jsonb_typeof(layout) = 'object'),
  -- Fundo da página do álbum: "#rrggbb" ou "preset:<id>" (null = padrão).
  background text check (background ~ '^(#[0-9a-fA-F]{6}|preset:[a-z0-9-]{1,40})$'),
  updated_at timestamptz not null default now(),
  primary key (user_id, album_id)
);

-- Perfil: banner, foto e mostruário. Fundos aceitam só "#rrggbb" ou "preset:<id>" (sem envio de imagens).
create table if not exists public.user_profiles (
  user_id text primary key check (user_id ~ '^[0-9]{1,20}$'),
  banner text check (banner ~ '^(#[0-9a-fA-F]{6}|preset:[a-z0-9-]{1,40})$'),
  avatar text check (avatar ~ '^(#[0-9a-fA-F]{6}|preset:[a-z0-9-]{1,40})$'),
  showcase_card_id text check (showcase_card_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  showcase_background text check (showcase_background ~ '^(#[0-9a-fA-F]{6}|preset:[a-z0-9-]{1,40})$'),
  updated_at timestamptz not null default now()
);


-- Permissões ------------------------------------------------------------------

alter table public.user_favorites enable row level security;
alter table public.user_albums enable row level security;
alter table public.user_profiles enable row level security;

revoke all on public.user_favorites, public.user_albums, public.card_favorite_counts from anon, authenticated;
grant select, insert, delete on public.user_favorites to service_role;
grant select, insert, update, delete on public.user_albums to service_role;
grant select on public.card_favorite_counts to service_role;
revoke all on public.user_profiles from anon, authenticated;
grant select, insert, update on public.user_profiles to service_role;

revoke all on function public.toggle_favorite(text, text) from public, anon, authenticated;
grant execute on function public.toggle_favorite(text, text) to service_role;
