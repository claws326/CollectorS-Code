-- Troca daily_pack_claims por public.users: uma linha por pessoa, com os nomes e o
-- dia do último pacote (last_pack_day), que garante 1 pacote por dia.
-- Rode DEPOIS da 004, no SQL Editor do Supabase, de uma vez (tudo numa transação).

begin;

-- 1. Tabela de usuários
create table if not exists public.users (
  user_id text primary key check (user_id ~ '^[0-9]{1,20}$'),
  user_name text,
  display_name text,
  last_pack_day date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.users enable row level security;
revoke all on public.users from anon, authenticated;
grant select, insert, update on public.users to service_role;

-- 2. Copia o que já existe: último pacote de cada pessoa + quem já tem cartas
insert into public.users (user_id, last_pack_day)
select user_id, max(claim_day)
  from public.daily_pack_claims
 group by user_id
on conflict (user_id) do nothing;

insert into public.users (user_id)
select distinct user_id from public.user_cards
on conflict (user_id) do nothing;

-- Nomes mais recentes que estiverem em user_cards
update public.users as u
   set user_name = c.user_name,
       display_name = c.display_name
  from (
    select distinct on (user_id) user_id, user_name, display_name
      from public.user_cards
     order by user_id, last_obtained_at desc
  ) as c
 where c.user_id = u.user_id;

-- 3. Função do pacote passa a usar users.last_pack_day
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
  insert into public.users as u (user_id, user_name, display_name, last_pack_day)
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

-- 4. daily_pack_claims não é mais usada
drop table public.daily_pack_claims;

commit;
