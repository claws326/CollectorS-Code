-- Quantidade de cartas + nomes de usuário/servidor em user_cards.
-- Rode no SQL Editor do Supabase, de uma vez (tudo numa transação).
--
-- • user_cards é recriada para as colunas ficarem nesta ordem:
--     user_id, display_name, card_id, card_count, user_name, guild_id, guild_name,
--     first_obtained_at, last_obtained_at
--   (o Postgres não reordena colunas; os dados atuais são copiados com card_count = 1).
-- • daily_pack_claims: discord_user_id passa a se chamar user_id.
-- • claim_daily_pack ganha os nomes e soma +1 nas cartas repetidas.
--
-- Funciona tanto com a coluna antiga (discord_user_id) quanto com a já renomeada (user_id).

begin;

-- 1. Nomes antigos → user_id
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'user_cards' and column_name = 'discord_user_id') then
    alter table public.user_cards rename column discord_user_id to user_id;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'daily_pack_claims' and column_name = 'discord_user_id') then
    alter table public.daily_pack_claims rename column discord_user_id to user_id;
  end if;
end $$;

-- 2. user_cards nova, com as colunas na ordem pedida
create table public.user_cards_new (
  user_id text not null check (user_id ~ '^[0-9]{1,20}$'),
  display_name text,
  card_id text not null check (card_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  card_count integer not null default 1 check (card_count >= 1),
  user_name text,
  guild_id text check (guild_id ~ '^[0-9]{1,20}$'),
  guild_name text,
  first_obtained_at timestamptz not null default now(),
  last_obtained_at timestamptz not null default now()
);

insert into public.user_cards_new (user_id, card_id, card_count, first_obtained_at, last_obtained_at)
select user_id, card_id, 1, first_obtained_at, first_obtained_at
  from public.user_cards;

drop table public.user_cards;
alter table public.user_cards_new rename to user_cards;
alter table public.user_cards add constraint user_cards_pkey primary key (user_id, card_id);

alter table public.user_cards enable row level security;
revoke all on public.user_cards from anon, authenticated;
grant select, insert, update on public.user_cards, public.daily_pack_claims to service_role;

-- 3. Função do pacote: a versão antiga (3 parâmetros) sai, a nova entra
drop function if exists public.claim_daily_pack(text, text, text[]);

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

  insert into public.daily_pack_claims (user_id, claim_day)
  values (p_user_id, v_claim_day)
  on conflict (user_id, claim_day) do nothing;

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

commit;
