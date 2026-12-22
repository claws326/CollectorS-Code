-- CollectorS · schema do Supabase
-- Execute este arquivo no SQL Editor de um projeto NOVO.
-- Projeto que já existe? Rode as migrações de supabase/migrations/ que ainda não rodou.
--
-- O banco guarda só:
--   • imagens das cartas (Storage, bucket "cards");
--   • dados dos usuários (cartas, pacotes, pontos, favoritos, álbuns, perfil e prêmios).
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

-- ===================================================================================
-- Privacidade, histórico, repetidas, pacotes guardados e títulos (igual à migração 011)
-- ===================================================================================

-- Perfil ----------------------------------------------------------------------

alter table public.user_profiles
  add column if not exists is_public boolean not null default false,
  add column if not exists title_id text check (title_id ~ '^[a-z0-9][a-z0-9_:-]{0,79}$');

-- Busca de pessoas: só quem abriu o perfil aparece.
create or replace function public.search_players(p_term text)
returns table (user_id text, user_name text, display_name text)
language sql
stable
security definer
set search_path = public
as $$
  select d.user_id, d.user_name, d.display_name
    from public.user_daily_pack as d
    join public.user_profiles as p on p.user_id = d.user_id and p.is_public
   where length(p_term) >= 2
     -- position em vez de like: % e _ digitados na busca não viram curinga.
     and (position(lower(p_term) in lower(coalesce(d.user_name, ''))) > 0
          or position(lower(p_term) in lower(coalesce(d.display_name, ''))) > 0)
   order by d.updated_at desc
   limit 10;
$$;

-- Pacotes guardados -----------------------------------------------------------

-- pack_stock = pacotes guardados; stock_day = até que dia eles já foram contados.
alter table public.user_daily_pack
  add column if not exists pack_stock integer not null default 0 check (pack_stock between 0 and 7),
  add column if not exists stock_day date;

-- Repetidas e carta escolhida ---------------------------------------------------

create table if not exists public.user_progress (
  user_id text primary key check (user_id ~ '^[0-9]{1,20}$'),
  points integer not null default 0 check (points >= 0),
  target_card_id text check (target_card_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  updated_at timestamptz not null default now()
);

-- Prêmios -----------------------------------------------------------------------

create table if not exists public.user_rewards (
  user_id text not null check (user_id ~ '^[0-9]{1,20}$'),
  reward_id text not null check (reward_id ~ '^[a-z0-9][a-z0-9_:-]{0,79}$'),
  earned_on date not null default current_date,
  primary key (user_id, reward_id)
);

-- Histórico ---------------------------------------------------------------------

-- Só ID, dia (sem hora) e ação. Sem nome, servidor, IP nem aparelho.
create table if not exists public.pack_log (
  id bigint generated always as identity primary key,
  user_id text not null check (user_id ~ '^[0-9]{1,20}$'),
  day date not null,
  action text not null check (action in ('primeiro_pacote', 'pacote', 'alvo', 'resgate'))
);
create index if not exists pack_log_user_id_idx on public.pack_log (user_id);
create index if not exists pack_log_day_idx on public.pack_log (day);

-- Totais por dia, sem ID de ninguém: o que sobra depois dos 90 dias.
create table if not exists public.pack_log_totals (
  day date not null,
  action text not null,
  total integer not null,
  primary key (day, action)
);

-- Abrir pacote ------------------------------------------------------------------

/* Quantos pacotes a pessoa tem agora: os guardados mais um por dia que passou, até 7. */
create or replace function public.packs_ready(p_stock integer, p_stock_day date, p_last_pack_day date, p_today date)
returns integer
language sql
immutable
set search_path = public
as $$
  select case
    when p_stock_day is not null then least(7, p_stock + greatest(0, p_today - p_stock_day))
    when p_last_pack_day is not null then least(7, greatest(0, p_today - p_last_pack_day))
    else 1
  end;
$$;

-- Abre UM pacote. Tudo ou nada: se algo falhar, o pacote não é gasto.
-- p_expected: quantos pacotes a tela mostrava. Num clique duplo, o segundo pedido não bate e é recusado.
-- p_points_cap: com a coleção completa, a barra para neste valor.
-- p_free: modo de teste (não gasta pacote).
create or replace function public.open_pack(
  p_user_id text,
  p_timezone text,
  p_card_ids text[],
  p_user_name text default null,
  p_display_name text default null,
  p_guild_id text default null,
  p_expected integer default null,
  p_points_cap integer default null,
  p_free boolean default false
)
returns table (packs_left integer, points integer, repeated integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date;
  v_user_name text := nullif(left(trim(p_user_name), 100), '');
  v_display_name text := nullif(left(trim(p_display_name), 100), '');
  v_row public.user_daily_pack%rowtype;
  v_first boolean;
  v_ready integer;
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

  -- Um pedido por vez para a mesma pessoa (pacote, resgate e apagar usam a mesma trava).
  perform pg_advisory_xact_lock(0, hashtext(p_user_id));
  v_today := (now() at time zone p_timezone)::date;

  select * into v_row from public.user_daily_pack as u where u.user_id = p_user_id;
  v_first := not found;
  v_ready := packs_ready(v_row.pack_stock, v_row.stock_day, v_row.last_pack_day, v_today);

  if not p_free then
    if v_ready < 1 then
      raise exception using errcode = 'P0001', message = 'PACK_ALREADY_OPENED';
    end if;
    if p_expected is not null and p_expected <> v_ready then
      raise exception using errcode = 'P0001', message = 'PACK_CHANGED';
    end if;
    v_ready := v_ready - 1;
  end if;

  insert into public.user_daily_pack as u (user_id, user_name, display_name, last_pack_day, pack_stock, stock_day)
  values (p_user_id, v_user_name, v_display_name, v_today, v_ready, v_today)
  on conflict (user_id) do update
    set last_pack_day = excluded.last_pack_day,
        pack_stock = excluded.pack_stock,
        stock_day = greatest(excluded.stock_day, u.stock_day),
        user_name = coalesce(excluded.user_name, u.user_name),
        display_name = coalesce(excluded.display_name, u.display_name),
        updated_at = now();

  select count(*)::integer into repeated
    from public.user_cards as c
   where c.user_id = p_user_id and c.card_id = any (p_card_ids);

  -- guild_name não é mais gravado.
  insert into public.user_cards as owned (user_id, display_name, card_id, card_count, user_name, guild_id)
  select p_user_id, v_display_name, id, 1, v_user_name, p_guild_id
    from unnest(p_card_ids) as id
  on conflict (user_id, card_id) do update
    set card_count = owned.card_count + 1,
        last_obtained_at = now(),
        guild_id = coalesce(excluded.guild_id, owned.guild_id),
        guild_name = null;

  update public.user_cards as c
     set user_name = coalesce(v_user_name, c.user_name),
         display_name = coalesce(v_display_name, c.display_name)
   where c.user_id = p_user_id
     and (c.user_name is distinct from coalesce(v_user_name, c.user_name)
          or c.display_name is distinct from coalesce(v_display_name, c.display_name));

  -- Cada repetida vale +1 ponto. Com teto, a barra nunca diminui: só para de crescer.
  insert into public.user_progress as g (user_id, points)
  values (p_user_id, least(repeated, coalesce(p_points_cap, repeated)))
  on conflict (user_id) do update
    set points = case
          when p_points_cap is null then g.points + repeated
          else greatest(g.points, least(g.points + repeated, p_points_cap))
        end,
        updated_at = now()
  returning g.points into points;

  if v_first then
    insert into public.pack_log (user_id, day, action) values (p_user_id, v_today, 'primeiro_pacote');
  end if;
  insert into public.pack_log (user_id, day, action) values (p_user_id, v_today, 'pacote');

  packs_left := v_ready;
  return next;
end;
$$;

-- Carta escolhida -----------------------------------------------------------------

create or replace function public.set_target(p_user_id text, p_card_id text, p_timezone text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone p_timezone)::date;
begin
  if p_user_id is null or p_user_id !~ '^[0-9]{1,20}$' then
    raise exception using errcode = '22023', message = 'INVALID_DISCORD_USER_ID';
  end if;
  perform pg_advisory_xact_lock(0, hashtext(p_user_id));

  insert into public.user_progress as g (user_id, target_card_id)
  values (p_user_id, p_card_id)
  on conflict (user_id) do update set target_card_id = excluded.target_card_id, updated_at = now();

  if p_card_id is not null and not exists (
    select 1 from public.pack_log as l where l.user_id = p_user_id and l.day = v_today and l.action = 'alvo'
  ) then
    insert into public.pack_log (user_id, day, action) values (p_user_id, v_today, 'alvo');
  end if;
end;
$$;

-- Troca p_cost pontos por 1 cópia da carta escolhida. A troca só vale para cartas que faltam.
-- p_expected_points: quantos pontos a tela mostrava (o segundo de dois cliques juntos é recusado).
create or replace function public.redeem_target(
  p_user_id text,
  p_card_id text,
  p_cost integer,
  p_expected_points integer,
  p_timezone text,
  p_user_name text default null,
  p_display_name text default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.user_progress%rowtype;
  v_points integer;
begin
  if p_user_id is null or p_user_id !~ '^[0-9]{1,20}$' then
    raise exception using errcode = '22023', message = 'INVALID_DISCORD_USER_ID';
  end if;
  if p_cost is null or p_cost < 1 then
    raise exception using errcode = '22023', message = 'INVALID_COST';
  end if;
  perform pg_advisory_xact_lock(0, hashtext(p_user_id));

  select * into v_row from public.user_progress as g where g.user_id = p_user_id;
  if v_row.target_card_id is distinct from p_card_id or p_card_id is null
     or v_row.points is distinct from p_expected_points then
    raise exception using errcode = 'P0001', message = 'TARGET_CHANGED';
  end if;
  if v_row.points < p_cost then
    raise exception using errcode = 'P0001', message = 'NOT_ENOUGH_POINTS';
  end if;

  if exists (select 1 from public.user_cards as c where c.user_id = p_user_id and c.card_id = p_card_id) then
    raise exception using errcode = 'P0001', message = 'TARGET_OWNED';
  end if;

  update public.user_progress as g
     set points = g.points - p_cost, target_card_id = null, updated_at = now()
   where g.user_id = p_user_id
  returning g.points into v_points;

  insert into public.user_cards (user_id, display_name, card_id, card_count, user_name)
  values (p_user_id, nullif(left(trim(p_display_name), 100), ''), p_card_id, 1, nullif(left(trim(p_user_name), 100), ''));

  insert into public.pack_log (user_id, day, action)
  values (p_user_id, (now() at time zone p_timezone)::date, 'resgate');
  return v_points;
end;
$$;

-- Apagar os próprios dados ----------------------------------------------------------

-- Apaga tudo de UMA pessoa, numa operação só. Não tem volta.
create or replace function public.delete_user_data(p_user_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null or p_user_id !~ '^[0-9]{1,20}$' then
    raise exception using errcode = '22023', message = 'INVALID_DISCORD_USER_ID';
  end if;
  perform pg_advisory_xact_lock(0, hashtext(p_user_id));
  delete from public.user_cards as t where t.user_id = p_user_id;
  delete from public.user_daily_pack as t where t.user_id = p_user_id;
  delete from public.user_favorites as t where t.user_id = p_user_id;
  delete from public.user_albums as t where t.user_id = p_user_id;
  delete from public.user_profiles as t where t.user_id = p_user_id;
  delete from public.user_progress as t where t.user_id = p_user_id;
  delete from public.user_rewards as t where t.user_id = p_user_id;
  delete from public.pack_log as t where t.user_id = p_user_id;
end;
$$;

-- Limpeza e números do histórico ------------------------------------------------------

-- O bot chama uma vez por dia: soma o que passou de 90 dias nos totais e apaga as linhas com ID.
create or replace function public.clean_pack_log(p_timezone text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_removed integer;
begin
  with removed as (
    delete from public.pack_log as l
     where l.day < (now() at time zone p_timezone)::date - 90
    returning l.day, l.action
  ), summed as (
    insert into public.pack_log_totals as t (day, action, total)
    select r.day, r.action, count(*)::integer from removed as r group by r.day, r.action
    on conflict (day, action) do update set total = t.total + excluded.total
    returning 1
  )
  select count(*)::integer into v_removed from removed;
  return v_removed;
end;
$$;

-- Contagens do conjunto (npm run numeros). Nunca devolve ID nem dado de uma pessoa.
create or replace function public.pack_numbers(p_timezone text)
returns table (
  first_packs integer,
  could_return integer,
  returned integer,
  packs_opened integer,
  packs_available integer,
  chose_target integer,
  redeemed integer
)
language sql
stable
security definer
set search_path = public
as $$
  with today as (select (now() at time zone p_timezone)::date as day),
  firsts as (select l.user_id, min(l.day) as day from pack_log l where l.action = 'primeiro_pacote' group by l.user_id)
  select
    (select count(*) from firsts)::integer,
    -- Quem já teve a segunda semana inteira para voltar, e quem voltou nela (dias 7 a 13).
    (select count(*) from firsts f, today t where t.day - f.day >= 14)::integer,
    (select count(*) from firsts f, today t where t.day - f.day >= 14 and exists (
      select 1 from pack_log l where l.user_id = f.user_id and l.action = 'pacote' and l.day between f.day + 7 and f.day + 13))::integer,
    (select count(*) from pack_log l join firsts f using (user_id) where l.action = 'pacote')::integer,
    (select coalesce(sum(t.day - f.day + 1), 0) from firsts f, today t)::integer,
    (select count(distinct l.user_id) from pack_log l where l.action = 'alvo')::integer,
    (select count(*) from pack_log l where l.action = 'resgate')::integer;
$$;

-- Permissões: só o servidor do bot (service_role) ----------------------------------------

alter table public.user_progress enable row level security;
alter table public.user_rewards enable row level security;
alter table public.pack_log enable row level security;
alter table public.pack_log_totals enable row level security;
revoke all on public.user_progress, public.user_rewards, public.pack_log, public.pack_log_totals from anon, authenticated;
grant select on public.user_progress, public.pack_log, public.pack_log_totals to service_role;
grant select, insert on public.user_rewards to service_role;

revoke all on function
  public.packs_ready(integer, date, date, date),
  public.search_players(text),
  public.open_pack(text, text, text[], text, text, text, integer, integer, boolean),
  public.set_target(text, text, text),
  public.redeem_target(text, text, integer, integer, text, text, text),
  public.delete_user_data(text),
  public.clean_pack_log(text),
  public.pack_numbers(text)
from public, anon, authenticated;
grant execute on function
  public.search_players(text),
  public.open_pack(text, text, text[], text, text, text, integer, integer, boolean),
  public.set_target(text, text, text),
  public.redeem_target(text, text, integer, integer, text, text, text),
  public.delete_user_data(text),
  public.clean_pack_log(text),
  public.pack_numbers(text)
to service_role;

-- Faz a API do Supabase enxergar as novidades na hora.
notify pgrst, 'reload schema';
