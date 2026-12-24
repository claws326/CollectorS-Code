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
  add column if not exists title_id text check (title_id ~ '^[a-z0-9][a-z0-9_:-]{0,79}$'),
  -- Mostruário: as cartas dos lados (a do meio é showcase_card_id).
  add column if not exists showcase_left_id text check (showcase_left_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  add column if not exists showcase_right_id text check (showcase_right_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  -- Peças do perfil (forma, cor de destaque, moldura, estampa e disposição do mostruário).
  add column if not exists look jsonb not null default '{}'::jsonb check (jsonb_typeof(look) = 'object');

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

-- Lista de perfis abertos (embaixo da busca do site), pelo nome: não mostra quem jogou por último.
create or replace function public.list_players(p_offset integer, p_limit integer)
returns table (user_id text, user_name text, display_name text)
language sql
stable
security definer
set search_path = public
as $$
  select d.user_id, d.user_name, d.display_name
    from public.user_daily_pack as d
    join public.user_profiles as p on p.user_id = d.user_id and p.is_public
   order by lower(coalesce(d.display_name, d.user_name, '')), d.user_id
  offset greatest(coalesce(p_offset, 0), 0)
   limit least(greatest(coalesce(p_limit, 1), 1), 51);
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

-- O que a pessoa já viu ------------------------------------------------------------

create table if not exists public.user_seen (
  user_id text not null check (user_id ~ '^[0-9]{1,20}$'),
  item text not null check (item ~ '^[a-z0-9][a-z0-9_:-]{0,79}$'),
  primary key (user_id, item)
);

-- Histórico ---------------------------------------------------------------------

-- Só ID, dia (sem hora) e ação. Sem nome, servidor, IP nem aparelho.
create table if not exists public.pack_log (
  id bigint generated always as identity primary key,
  user_id text not null check (user_id ~ '^[0-9]{1,20}$'),
  day date not null,
  action text not null
);
alter table public.pack_log drop constraint if exists pack_log_action_check;
alter table public.pack_log add constraint pack_log_action_check
  check (action in ('abriu', 'primeiro_pacote', 'pacote', 'alvo', 'resgate'));
create index if not exists pack_log_user_id_idx on public.pack_log (user_id);
create index if not exists pack_log_day_idx on public.pack_log (day);

-- Totais por dia, sem ID de ninguém: o que sobra depois dos 90 dias.
create table if not exists public.pack_log_totals (
  day date not null,
  action text not null,
  total integer not null,
  primary key (day, action)
);

-- Contadores por dia, sem ID de ninguém (tentativas e erros de pacote, idioma, aparelho…).
create table if not exists public.daily_counts (
  day date not null,
  name text not null check (name ~ '^[a-z0-9][a-z0-9_:-]{0,99}$'),
  total integer not null,
  primary key (day, name)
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
-- p_expected: quantos pacotes a tela mostrava. Num clique duplo, o segundo encontra um a menos
-- e é recusado. Se o dia virou com a tela aberta, há um a mais e o pedido vale.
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
    if p_expected is not null and p_expected > v_ready then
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

-- Troca p_cost pontos por um item de perfil (quem confere a ordem e a coleção completa é o servidor).
create or replace function public.redeem_item(p_user_id text, p_item_id text, p_cost integer, p_expected_points integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_points integer;
begin
  if p_user_id is null or p_user_id !~ '^[0-9]{1,20}$' then
    raise exception using errcode = '22023', message = 'INVALID_DISCORD_USER_ID';
  end if;
  if p_cost is null or p_cost < 1 then
    raise exception using errcode = '22023', message = 'INVALID_COST';
  end if;
  perform pg_advisory_xact_lock(0, hashtext(p_user_id));

  select g.points into v_points from public.user_progress as g where g.user_id = p_user_id;
  if v_points is distinct from p_expected_points
     or exists (select 1 from public.user_rewards as r where r.user_id = p_user_id and r.reward_id = p_item_id) then
    raise exception using errcode = 'P0001', message = 'ITEM_CHANGED';
  end if;
  if coalesce(v_points, 0) < p_cost then
    raise exception using errcode = 'P0001', message = 'NOT_ENOUGH_POINTS';
  end if;
  update public.user_progress as g set points = g.points - p_cost, updated_at = now() where g.user_id = p_user_id;
  insert into public.user_rewards (user_id, reward_id) values (p_user_id, p_item_id);
  return v_points - p_cost;
end;
$$;

-- Apagar os próprios dados ----------------------------------------------------------

-- Trocas entre pessoas ------------------------------------------------------------------

-- Entram desligadas: só funcionam com "trades": { "enabled": true } no cards.json e com a pessoa tendo ligado
-- as trocas dela. Uma carta por uma carta, com código passado por fora do app.
alter table public.user_profiles add column if not exists trades_on boolean not null default false;

-- status: aberta (esperando alguém), proposta (esperando quem oferece), recusada (a mesma pessoa pode propor de novo),
-- feita ou cancelada. Quem apaga os dados some daqui (o ID vira null), e tudo some depois de 90 dias.
create table if not exists public.trades (
  id integer generated always as identity primary key,
  code text unique check (code ~ '^[A-Z2-9]{12}$'),
  status text not null default 'aberta' check (status in ('aberta', 'proposta', 'recusada', 'feita', 'cancelada')),
  from_id text check (from_id ~ '^[0-9]{1,20}$'),
  from_card text not null check (from_card ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  to_id text check (to_id ~ '^[0-9]{1,20}$'),
  to_card text check (to_card ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  -- Quantas propostas já houve. Vai junto na confirmação: se a proposta mudou, ela é recusada.
  proposal integer not null default 0,
  expires_at timestamptz,
  -- Dia em que terminou (sem hora).
  day date,
  -- Quem recebeu a proposta de volta já viu o resultado.
  to_seen boolean not null default false,
  check (from_id <> to_id),
  check (from_card <> to_card)
);
create unique index if not exists trades_one_offer_idx on public.trades (from_id) where status in ('aberta', 'proposta', 'recusada');
create unique index if not exists trades_one_proposal_idx on public.trades (to_id) where status in ('proposta', 'recusada');
create index if not exists trades_from_id_idx on public.trades (from_id);
create index if not exists trades_to_id_idx on public.trades (to_id);

-- Trava as duas pessoas, sempre na mesma ordem: duas trocas cruzadas não travam uma à outra.
create or replace function public.lock_people(p_first text, p_second text)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_first integer := hashtext(p_first);
  v_second integer := coalesce(hashtext(p_second), hashtext(p_first));
begin
  perform pg_advisory_xact_lock(0, least(v_first, v_second));
  perform pg_advisory_xact_lock(0, greatest(v_first, v_second));
end;
$$;

-- Por que a pessoa não pode trocar agora: OFF, NEW_ACCOUNT ou LIMIT. null = pode.
create or replace function public.trade_barrier(p_user_id text, p_timezone text, p_rules jsonb)
returns text
language sql
stable
set search_path = public
as $$
  with today as (select (now() at time zone p_timezone)::date as day),
  done as (select t.day from public.trades as t where t.status = 'feita' and p_user_id in (t.from_id, t.to_id))
  select case
    when not coalesce((select p.trades_on from public.user_profiles as p where p.user_id = p_user_id), false) then 'OFF'
    -- Pacotes contados pelas cartas: o histórico some depois de 90 dias, e quem ficou parado não perde o direito.
    when coalesce((select sum(c.card_count) from public.user_cards as c where c.user_id = p_user_id), 0) < (p_rules ->> 'minCards')::integer
      or coalesce((select (d.created_at at time zone p_timezone)::date from public.user_daily_pack as d where d.user_id = p_user_id), today.day)
         > today.day - (p_rules ->> 'minDays')::integer then 'NEW_ACCOUNT'
    when (select count(*) from done where done.day = today.day) >= (p_rules ->> 'perDay')::integer then 'LIMIT'
  end from today;
$$;

create or replace function public.has_spare(p_user_id text, p_card_id text)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (select 1 from public.user_cards as c where c.user_id = p_user_id and c.card_id = p_card_id and c.card_count >= 2);
$$;

create or replace function public.owns_card(p_user_id text, p_card_id text)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (select 1 from public.user_cards as c where c.user_id = p_user_id and c.card_id = p_card_id);
$$;

-- Cria a oferta. A carta continua com a dona até a confirmação.
create or replace function public.offer_trade(p_user_id text, p_card_id text, p_code text, p_hours integer, p_timezone text, p_rules jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_barrier text;
  v_id integer;
begin
  perform lock_people(p_user_id, null);
  delete from public.trades as t where t.from_id = p_user_id and t.status <> 'feita' and t.expires_at <= now();
  if exists (select 1 from public.trades as t where t.from_id = p_user_id and t.status in ('aberta', 'proposta', 'recusada')) then
    raise exception using errcode = 'P0001', message = 'ALREADY_OPEN';
  end if;
  v_barrier := trade_barrier(p_user_id, p_timezone, p_rules);
  if v_barrier is not null then raise exception using errcode = 'P0001', message = v_barrier; end if;
  if not has_spare(p_user_id, p_card_id) then raise exception using errcode = 'P0001', message = 'NO_SPARE'; end if;
  insert into public.trades (code, from_id, from_card, expires_at)
  values (p_code, p_user_id, p_card_id, now() + make_interval(hours => p_hours))
  returning id into v_id;
  return v_id;
end;
$$;

-- Acha a oferta de um código para esta pessoa. Código errado, vencido, usado ou preso a outra pessoa dá a mesma
-- resposta: BAD_CODE.
create or replace function public.find_trade(p_user_id text, p_code text)
returns setof public.trades
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_trade public.trades%rowtype;
begin
  select * into v_trade from public.trades as t where t.code = p_code and t.expires_at > now();
  if v_trade.from_id = p_user_id then raise exception using errcode = 'P0001', message = 'OWN_CODE'; end if;
  if v_trade.id is null or v_trade.from_id is null
     or not (v_trade.status = 'aberta' or (v_trade.status = 'recusada' and v_trade.to_id = p_user_id)) then
    raise exception using errcode = 'P0001', message = 'BAD_CODE';
  end if;
  return next v_trade;
end;
$$;

-- Propõe a carta. O código fica preso a esta pessoa até ela desistir.
create or replace function public.propose_trade(p_user_id text, p_code text, p_card_id text, p_timezone text, p_rules jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trade public.trades%rowtype;
  v_barrier text;
begin
  select * into v_trade from find_trade(p_user_id, p_code);
  perform lock_people(p_user_id, v_trade.from_id);
  perform 1 from public.trades as t where t.id = v_trade.id for update;
  -- De novo, agora com a trava: outra pessoa pode ter usado o código neste instante.
  select * into v_trade from find_trade(p_user_id, p_code);

  v_barrier := trade_barrier(p_user_id, p_timezone, p_rules);
  if v_barrier is not null then raise exception using errcode = 'P0001', message = v_barrier; end if;
  if trade_barrier(v_trade.from_id, p_timezone, p_rules) is not null then raise exception using errcode = 'P0001', message = 'OTHER_CANNOT'; end if;
  if owns_card(p_user_id, v_trade.from_card) then raise exception using errcode = 'P0001', message = 'ALREADY_OWNED'; end if;
  if owns_card(v_trade.from_id, p_card_id) then raise exception using errcode = 'P0001', message = 'OTHER_OWNS'; end if;
  if p_card_id = v_trade.from_card then raise exception using errcode = 'P0001', message = 'SAME_CARD'; end if;
  if not has_spare(p_user_id, p_card_id) or not has_spare(v_trade.from_id, v_trade.from_card) then
    raise exception using errcode = 'P0001', message = 'NO_SPARE';
  end if;
  -- Proposta vencida ou recusada em outro código é solta sozinha. Só a que ainda espera resposta impede esta.
  update public.trades as t set status = 'aberta', to_id = null, to_card = null
   where t.to_id = p_user_id and t.id <> v_trade.id
     and (t.status = 'recusada' or (t.status = 'proposta' and t.expires_at <= now()));
  if exists (select 1 from public.trades as t where t.to_id = p_user_id and t.id <> v_trade.id and t.status = 'proposta') then
    raise exception using errcode = 'P0001', message = 'ALREADY_PROPOSED';
  end if;

  update public.trades as t set status = 'proposta', to_id = p_user_id, to_card = p_card_id, proposal = t.proposal + 1 where t.id = v_trade.id;
  return v_trade.id;
end;
$$;

-- Quem ofereceu confirma. Tudo é conferido de novo e gravado junto: ou as duas cartas mudam de dono, ou nada muda.
-- p_proposal: a proposta que estava na tela. Segundo clique: devolve false, sem trocar de novo.
create or replace function public.confirm_trade(p_user_id text, p_trade_id integer, p_proposal integer, p_timezone text, p_rules jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trade public.trades%rowtype;
  v_barrier text;
  v_moved integer;
begin
  select * into v_trade from public.trades as t where t.id = p_trade_id and t.from_id = p_user_id;
  if v_trade.id is null then raise exception using errcode = 'P0001', message = 'CANCELLED'; end if;
  perform lock_people(p_user_id, v_trade.to_id);
  select * into v_trade from public.trades as t where t.id = p_trade_id and t.from_id = p_user_id for update;
  if v_trade.id is null or v_trade.status = 'cancelada' then raise exception using errcode = 'P0001', message = 'CANCELLED'; end if;
  if v_trade.proposal is distinct from p_proposal then raise exception using errcode = 'P0001', message = 'CHANGED'; end if;
  if v_trade.status = 'feita' then return false; end if;
  if v_trade.status <> 'proposta' or v_trade.expires_at <= now() then raise exception using errcode = 'P0001', message = 'CANCELLED'; end if;

  v_barrier := trade_barrier(p_user_id, p_timezone, p_rules);
  if v_barrier is not null then raise exception using errcode = 'P0001', message = v_barrier; end if;
  if trade_barrier(v_trade.to_id, p_timezone, p_rules) is not null then raise exception using errcode = 'P0001', message = 'OTHER_CANNOT'; end if;
  if owns_card(p_user_id, v_trade.to_card) or owns_card(v_trade.to_id, v_trade.from_card) then
    raise exception using errcode = 'P0001', message = 'ONE_OWNS';
  end if;
  if not has_spare(p_user_id, v_trade.from_card) or not has_spare(v_trade.to_id, v_trade.to_card) then
    raise exception using errcode = 'P0001', message = 'NO_SPARE';
  end if;

  update public.user_cards as c set card_count = c.card_count - 1
   where (c.user_id, c.card_id) in ((p_user_id, v_trade.from_card), (v_trade.to_id, v_trade.to_card)) and c.card_count >= 2;
  get diagnostics v_moved = row_count;
  if v_moved <> 2 then raise exception using errcode = 'P0001', message = 'NO_SPARE'; end if;
  -- Carta que chega por troca não dá ponto na barra.
  insert into public.user_cards (user_id, card_id, card_count, user_name, display_name)
  select d.user_id, case when d.user_id = p_user_id then v_trade.to_card else v_trade.from_card end, 1, d.user_name, d.display_name
    from public.user_daily_pack as d where d.user_id in (p_user_id, v_trade.to_id);
  get diagnostics v_moved = row_count;
  if v_moved <> 2 then raise exception using errcode = 'P0001', message = 'NO_SPARE'; end if;
  -- Se a carta que chegou era a escolhida na barra, a escolha é limpa.
  update public.user_progress as g set target_card_id = null
   where (g.user_id, g.target_card_id) in ((p_user_id, v_trade.to_card), (v_trade.to_id, v_trade.from_card));
  update public.trades as t set status = 'feita', code = null, expires_at = null, day = (now() at time zone p_timezone)::date where t.id = v_trade.id;
  return true;
end;
$$;

-- Encerra ou devolve uma troca que ainda não foi feita. p_action:
--   cancelar  quem ofereceu desiste      recusar   quem ofereceu não quis a carta (até 5 propostas por código)
--   desistir  quem propôs desiste, e o código volta a valer para qualquer pessoa
-- Devolve o ID da outra pessoa, ou null.
create or replace function public.close_trade(p_user_id text, p_trade_id integer, p_action text, p_timezone text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trade public.trades%rowtype;
  v_owner boolean;
begin
  perform lock_people(p_user_id, null);
  select * into v_trade from public.trades as t where t.id = p_trade_id and p_user_id in (t.from_id, t.to_id) for update;
  v_owner := v_trade.from_id = p_user_id;
  if v_trade.id is null or v_trade.status in ('feita', 'cancelada')
     or v_owner is distinct from (p_action in ('cancelar', 'recusar'))
     or (p_action = 'recusar' and v_trade.status <> 'proposta') then
    raise exception using errcode = 'P0001', message = 'CANCELLED';
  end if;
  if p_action = 'desistir' then
    update public.trades as t set status = 'aberta', to_id = null, to_card = null where t.id = v_trade.id;
  elsif p_action = 'recusar' and v_trade.proposal < 5 then
    update public.trades as t set status = 'recusada', to_card = null where t.id = v_trade.id;
  else
    update public.trades as t set status = 'cancelada', code = null, day = (now() at time zone p_timezone)::date where t.id = v_trade.id;
  end if;
  return case when v_owner then v_trade.to_id else v_trade.from_id end;
end;
$$;

-- Liga ou desliga as trocas da própria pessoa. Desligar cancela a oferta e a proposta abertas.
create or replace function public.set_trades_on(p_user_id text, p_on boolean, p_timezone text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null or p_user_id !~ '^[0-9]{1,20}$' then
    raise exception using errcode = '22023', message = 'INVALID_DISCORD_USER_ID';
  end if;
  perform lock_people(p_user_id, null);
  insert into public.user_profiles (user_id, trades_on) values (p_user_id, p_on)
  on conflict (user_id) do update set trades_on = excluded.trades_on;
  if not p_on then
    update public.trades as t set status = 'aberta', to_id = null, to_card = null where t.to_id = p_user_id and t.status in ('proposta', 'recusada');
    update public.trades as t set status = 'cancelada', code = null, day = (now() at time zone p_timezone)::date
     where t.from_id = p_user_id and t.status in ('aberta', 'proposta', 'recusada');
  end if;
end;
$$;

-- Quem recebeu um código já viu o resultado (feita ou cancelada).
create or replace function public.trade_seen(p_user_id text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.trades as t set to_seen = true where t.to_id = p_user_id and t.status in ('feita', 'cancelada') and not t.to_seen;
$$;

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
  delete from public.user_seen as t where t.user_id = p_user_id;
  delete from public.pack_log as t where t.user_id = p_user_id;
  -- Trocas: a oferta dela é cancelada, a proposta dela solta o código, e o ID sai também das já feitas.
  update public.trades as t set status = 'aberta', to_id = null, to_card = null where t.to_id = p_user_id and t.status in ('proposta', 'recusada');
  update public.trades as t set status = 'cancelada', code = null, day = current_date where t.from_id = p_user_id and t.status in ('aberta', 'proposta', 'recusada');
  update public.trades as t set from_id = nullif(t.from_id, p_user_id), to_id = nullif(t.to_id, p_user_id) where p_user_id in (t.from_id, t.to_id);
  delete from public.trades as t where t.from_id is null and t.to_id is null;
end;
$$;

-- Cartas especiais (entregues à mão) -------------------------------------------------

-- Entrega 1 cópia, sem dar ponto. false = a pessoa já tinha. Recusa quem nunca abriu um pacote.
-- p_reward: prêmio que vai junto (moldura e título do primeiro teste). Entregar de novo não duplica nada.
drop function if exists public.grant_card(text, text);
create or replace function public.grant_card(p_user_id text, p_card_id text, p_reward text default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.user_daily_pack%rowtype;
  v_new boolean;
begin
  perform pg_advisory_xact_lock(0, hashtext(p_user_id));
  select * into v_row from public.user_daily_pack as u where u.user_id = p_user_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'UNKNOWN_USER';
  end if;
  insert into public.user_cards (user_id, display_name, card_id, card_count, user_name)
  values (p_user_id, v_row.display_name, p_card_id, 1, v_row.user_name)
  on conflict (user_id, card_id) do nothing;
  v_new := found;
  if p_reward is not null then
    insert into public.user_rewards (user_id, reward_id) values (p_user_id, p_reward) on conflict do nothing;
  end if;
  return v_new;
end;
$$;

-- Desfaz uma entrega: tira a carta, o favorito e o lugar no mostruário. false = a pessoa não tinha.
-- p_reward e p_piece: tira também o prêmio, o título e a moldura que vieram junto.
drop function if exists public.revoke_card(text, text);
create or replace function public.revoke_card(p_user_id text, p_card_id text, p_reward text default null, p_piece text default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_had boolean;
begin
  perform pg_advisory_xact_lock(0, hashtext(p_user_id));
  delete from public.user_cards as c where c.user_id = p_user_id and c.card_id = p_card_id;
  v_had := found;
  delete from public.user_favorites as f where f.user_id = p_user_id and f.card_id = p_card_id;
  update public.user_profiles as p
     set showcase_card_id = nullif(p.showcase_card_id, p_card_id),
         showcase_left_id = nullif(p.showcase_left_id, p_card_id),
         showcase_right_id = nullif(p.showcase_right_id, p_card_id)
   where p.user_id = p_user_id;
  if p_reward is not null then
    delete from public.user_rewards as r where r.user_id = p_user_id and r.reward_id = p_reward;
    update public.user_profiles as p
       set title_id = nullif(p.title_id, p_reward),
           look = case when p.look ->> 'moldura' = p_piece then p.look - 'moldura' else p.look end
     where p.user_id = p_user_id;
  end if;
  return v_had;
end;
$$;

-- Zerar as coleções do teste ----------------------------------------------------------

-- Só o comando npm run teste:zerar usa. p_apply = false apenas conta, sem mudar nada.
-- p_keep: cartas especiais, que ficam. p_expected_cards: total de cartas na cópia de segurança;
-- se mudou depois da cópia, recusa. p_earned: peças de perfil ganhas com cartas. Tudo ou nada.
create or replace function public.reset_collections(p_timezone text, p_keep text[], p_apply boolean, p_expected_cards integer default null, p_earned text[] default '{}')
returns table (people integer, cards integer, points integer, packs integer, rewards integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone p_timezone)::date;
  v_keep text[] := coalesce(p_keep, '{}');
begin
  if p_apply then
    lock table public.user_cards, public.user_daily_pack, public.user_progress, public.trades in exclusive mode;
  end if;

  select count(distinct c.user_id)::integer, coalesce(sum(c.card_count), 0)::integer into people, cards
    from public.user_cards as c where c.card_id <> all (v_keep);
  select coalesce(sum(g.points), 0)::integer into points from public.user_progress as g;
  select coalesce(sum(packs_ready(d.pack_stock, d.stock_day, d.last_pack_day, v_today)), 0)::integer into packs from public.user_daily_pack as d;
  -- Prêmio de quem participou do teste ("teste:...") não vem de cartas: fica.
  select count(*)::integer into rewards from public.user_rewards as r where r.reward_id not like 'teste:%';

  if p_apply then
    if p_expected_cards is distinct from cards then
      raise exception using errcode = 'P0001', message = 'DATA_CHANGED';
    end if;
    -- O Supabase exige "where" em todo delete e update.
    delete from public.user_cards as c where c.card_id <> all (v_keep);
    delete from public.user_favorites as f where f.card_id <> all (v_keep);
    delete from public.user_progress as t where t.user_id is not null;
    delete from public.user_rewards as t where t.reward_id not like 'teste:%';
    delete from public.user_seen as t where t.user_id is not null;
    delete from public.pack_log as t where t.id is not null;
    delete from public.pack_log_totals as t where t.day is not null;
    delete from public.daily_counts as t where t.day is not null;
    delete from public.trades as t where t.id is not null;
    -- Os fundos de prêmio começam com "premio-".
    update public.user_profiles as p
       set title_id = case when p.title_id like 'teste:%' then p.title_id end,
           -- Só saem as peças ganhas com cartas; as livres ficam.
           look = (select coalesce(jsonb_object_agg(e.key, e.value), '{}') from jsonb_each_text(p.look) as e where e.value is not null and e.value <> all (coalesce(p_earned, '{}'))),
           showcase_card_id = case when p.showcase_card_id = any (v_keep) then p.showcase_card_id end,
           showcase_left_id = case when p.showcase_left_id = any (v_keep) then p.showcase_left_id end,
           showcase_right_id = case when p.showcase_right_id = any (v_keep) then p.showcase_right_id end,
           banner = case when p.banner like 'preset:premio-%' then null else p.banner end,
           avatar = case when p.avatar like 'preset:premio-%' then null else p.avatar end,
           showcase_background = case when p.showcase_background like 'preset:premio-%' then null else p.showcase_background end
     where p.user_id is not null;
    update public.user_albums as a set background = null where a.background like 'preset:premio-%';
    update public.user_daily_pack as d set pack_stock = 1, stock_day = v_today, updated_at = now() where d.user_id is not null;
  end if;
  return next;
end;
$$;

-- Voltar atrás depois de zerar ---------------------------------------------------------

-- Só o comando npm run teste:restaurar usa. Junta a cópia com o que existe hoje e nunca tira nada: em cartas,
-- pontos e pacotes vale o maior número, e no perfil só volta o que está vazio. Quem apagou os dados não volta.
-- Rodar duas vezes dá o mesmo resultado. p_apply = false apenas conta. Tudo ou nada.
create or replace function public.restore_collections(p_tables jsonb, p_apply boolean)
returns table (people integer, cards integer, skipped integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_people text[];
begin
  if p_apply then
    lock table public.user_cards, public.user_daily_pack, public.user_progress, public.trades in exclusive mode;
  end if;

  -- Zerar mantém a linha de quem já jogou; "Apagar meus dados" remove. Sem a linha, ou com uma mais nova que
  -- a da cópia (apagou e voltou a jogar), a pessoa fica de fora.
  select coalesce(array_agg(d.user_id), '{}') into v_people
    from public.user_daily_pack as d
    join jsonb_populate_recordset(null::public.user_daily_pack, p_tables -> 'user_daily_pack') as b
      on b.user_id = d.user_id and d.created_at <= b.created_at + interval '1 second';
  select count(distinct b.user_id) filter (where b.user_id = any (v_people))::integer,
         coalesce(sum(b.card_count) filter (where b.user_id = any (v_people)), 0)::integer,
         count(distinct b.user_id) filter (where b.user_id <> all (v_people))::integer
    into people, cards, skipped
    from jsonb_populate_recordset(null::public.user_cards, p_tables -> 'user_cards') as b;

  if p_apply then
    insert into public.user_cards as c
      select b.* from jsonb_populate_recordset(null::public.user_cards, p_tables -> 'user_cards') as b where b.user_id = any (v_people)
      on conflict (user_id, card_id) do update
        set card_count = greatest(c.card_count, excluded.card_count),
            first_obtained_at = least(c.first_obtained_at, excluded.first_obtained_at);
    insert into public.user_favorites
      select b.* from jsonb_populate_recordset(null::public.user_favorites, p_tables -> 'user_favorites') as b where b.user_id = any (v_people)
      on conflict do nothing;
    insert into public.user_progress as g
      select b.* from jsonb_populate_recordset(null::public.user_progress, p_tables -> 'user_progress') as b where b.user_id = any (v_people)
      on conflict (user_id) do update
        set points = greatest(g.points, excluded.points), target_card_id = coalesce(g.target_card_id, excluded.target_card_id);
    -- Carta escolhida que a pessoa já tem de novo deixa de ser a escolhida.
    update public.user_progress as g set target_card_id = null
     where g.user_id = any (v_people)
       and exists (select 1 from public.user_cards as c where c.user_id = g.user_id and c.card_id = g.target_card_id);
    insert into public.user_rewards
      select b.* from jsonb_populate_recordset(null::public.user_rewards, p_tables -> 'user_rewards') as b where b.user_id = any (v_people)
      on conflict do nothing;
    insert into public.user_seen
      select b.* from jsonb_populate_recordset(null::public.user_seen, p_tables -> 'user_seen') as b where b.user_id = any (v_people)
      on conflict do nothing;
    update public.user_daily_pack as d
       set pack_stock = greatest(d.pack_stock, b.pack_stock), last_pack_day = greatest(d.last_pack_day, b.last_pack_day)
      from jsonb_populate_recordset(null::public.user_daily_pack, p_tables -> 'user_daily_pack') as b
     where d.user_id = b.user_id and d.user_id = any (v_people);
    -- Aberto ou fechado não muda: vale a escolha de hoje.
    update public.user_profiles as p
       set title_id = coalesce(p.title_id, b.title_id),
           look = jsonb_strip_nulls(b.look) || jsonb_strip_nulls(p.look),
           banner = coalesce(p.banner, b.banner),
           avatar = coalesce(p.avatar, b.avatar),
           showcase_background = coalesce(p.showcase_background, b.showcase_background),
           showcase_card_id = coalesce(p.showcase_card_id, case when b.showcase_card_id <> coalesce(p.showcase_left_id, '') and b.showcase_card_id <> coalesce(p.showcase_right_id, '') then b.showcase_card_id end),
           showcase_left_id = coalesce(p.showcase_left_id, case when b.showcase_left_id <> coalesce(p.showcase_card_id, '') and b.showcase_left_id <> coalesce(p.showcase_right_id, '') then b.showcase_left_id end),
           showcase_right_id = coalesce(p.showcase_right_id, case when b.showcase_right_id <> coalesce(p.showcase_card_id, '') and b.showcase_right_id <> coalesce(p.showcase_left_id, '') then b.showcase_right_id end)
      from jsonb_populate_recordset(null::public.user_profiles, p_tables -> 'user_profiles') as b
     where p.user_id = b.user_id and p.user_id = any (v_people);
    update public.user_albums as a set background = b.background
      from jsonb_populate_recordset(null::public.user_albums, p_tables -> 'user_albums') as b
     where a.user_id = b.user_id and a.user_id = any (v_people) and a.album_id = b.album_id and a.background is null;
    insert into public.pack_log overriding system value
      select b.* from jsonb_populate_recordset(null::public.pack_log, p_tables -> 'pack_log') as b where b.user_id = any (v_people)
      on conflict do nothing;
    -- Só as trocas já feitas, sem o ID de quem apagou os dados.
    insert into public.trades (id, status, from_id, from_card, to_id, to_card, proposal, day, to_seen) overriding system value
      select b.id, b.status, case when b.from_id = any (v_people) then b.from_id end, b.from_card, case when b.to_id = any (v_people) then b.to_id end, b.to_card, b.proposal, b.day, true
        from jsonb_populate_recordset(null::public.trades, p_tables -> 'trades') as b
       where b.status = 'feita' and (b.from_id = any (v_people) or b.to_id = any (v_people))
      on conflict do nothing;
    insert into public.pack_log_totals as t
      select b.* from jsonb_populate_recordset(null::public.pack_log_totals, p_tables -> 'pack_log_totals') as b
      on conflict (day, action) do update set total = greatest(t.total, excluded.total);
    insert into public.daily_counts as t
      select b.* from jsonb_populate_recordset(null::public.daily_counts, p_tables -> 'daily_counts') as b
      on conflict (day, name) do update set total = greatest(t.total, excluded.total);
  end if;
  return next;
end;
$$;

-- Limpeza e números do histórico ------------------------------------------------------

-- Registra que a pessoa abriu a plataforma: no máximo uma linha por dia, sem hora.
create or replace function public.log_visit(p_user_id text, p_timezone text)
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
  if not exists (
    select 1 from public.pack_log as l where l.user_id = p_user_id and l.day = v_today and l.action = 'abriu'
  ) then
    insert into public.pack_log (user_id, day, action) values (p_user_id, v_today, 'abriu');
  end if;
end;
$$;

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
  delete from public.trades as t where t.day < (now() at time zone p_timezone)::date - 90 or (t.status <> 'feita' and t.expires_at < now() - interval '7 days');
  return v_removed;
end;
$$;

-- Soma nos contadores do dia, sem dizer de quem: p_counts = {"nome": quanto somar}.
create or replace function public.count_events(p_timezone text, p_counts jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.daily_counts as t (day, name, total)
  select (now() at time zone p_timezone)::date, e.key, e.value::integer
    from jsonb_each_text(p_counts) as e where e.value::integer > 0 order by e.key
  on conflict (day, name) do update set total = t.total + excluded.total;
$$;

-- Métricas do conjunto (npm run numeros). Só contagens: nunca devolve ID nem dado de uma pessoa.
-- p_from e p_to: período do teste (vazio = tudo o que está guardado). p_ignore: contas da equipe
-- (os contadores sem ID não têm como tirar a equipe). p_goal: pontos por carta. p_cards: cartas que contam.
-- Uma semana só entra na conta depois de terminar para a pessoa.
drop function if exists public.pack_numbers(text);
create or replace function public.app_metrics(p_timezone text, p_from date, p_to date, p_ignore text[], p_goal integer, p_cards text[])
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with
  -- Último dia que conta: hoje, ou o fim do teste.
  today as (select least((now() at time zone p_timezone)::date, p_to) as day),
  events as (
    select l.user_id, l.day, l.action from pack_log l, today t
     where l.day >= coalesce(p_from, l.day) and l.day <= t.day and l.user_id <> all (coalesce(p_ignore, '{}'))
  ),
  visits as (select distinct user_id, day from events where action = 'abriu'),
  -- Primeiro dia com pacote no período: vale também para quem já jogava antes.
  firsts as (select user_id, min(day) as day from events where action = 'pacote' group by user_id),
  packs as (select e.user_id, e.day from events e join firsts f using (user_id) where e.action = 'pacote'),
  chose as (select user_id, min(day) as day from events where action = 'alvo' group by user_id),
  redeems as (select user_id, min(day) as day, count(*) as total from events where action = 'resgate' group by user_id),
  weeks as (
    select t.day - f.day as age,
           exists (select 1 from packs p where p.user_id = f.user_id and p.day between f.day + 1 and f.day + 6) as w1,
           exists (select 1 from packs p where p.user_id = f.user_id and p.day between f.day + 7 and f.day + 13) as w2,
           exists (select 1 from packs p where p.user_id = f.user_id and p.day between f.day + 21 and f.day + 27) as w4
      from firsts f, today t
  ),
  -- Dias em que a pessoa usou o app, com o dia anterior e o seguinte de uso.
  active as (
    select user_id, day, lead(day) over (partition by user_id order by day) as next_day
      from (select distinct user_id, day from events) d
  ),
  rhythm as (
    select count(*) / greatest(1, ceil((t.day - min(a.day) + 1) / 7.0)) as days_per_week from active a, today t group by a.user_id, t.day
  ),
  away as (
    select a.user_id, bool_or(a.next_day - a.day > 7) as came_back,
           bool_or(coalesce(a.next_day, t.day) - a.day > 7) as was_away
      from active a, today t group by a.user_id
  ),
  -- O que as pessoas têm agora.
  players as (
    select d.user_id, packs_ready(d.pack_stock, d.stock_day, d.last_pack_day, (now() at time zone p_timezone)::date) as ready,
           (select count(*) from user_cards c where c.user_id = d.user_id and c.card_id = any (p_cards)) as cards
      from user_daily_pack d where d.user_id <> all (coalesce(p_ignore, '{}'))
  ),
  finished as (
    select r.user_id, min(r.earned_on) as day from user_rewards r join players using (user_id)
     where r.reward_id like 'album:%' group by r.user_id
  ),
  counters as (
    select c.name, sum(c.total)::integer as total from daily_counts c, today t
     where c.day >= coalesce(p_from, c.day) and c.day <= t.day group by c.name
  )
  select jsonb_build_object(
    'visitors', (select count(distinct user_id) from visits),
    'visitorsWithPack', (select count(distinct v.user_id) from visits v join user_daily_pack d using (user_id)),
    'firstPacks', (select count(*) from firsts),
    'firstPacksVisited', (select count(*) from firsts f where exists (select 1 from visits v where v.user_id = f.user_id)),
    'firstPackSameDay', (select count(*) from firsts f where f.day = (select min(v.day) from visits v where v.user_id = f.user_id)),
    'chose', (select count(*) from chose join firsts using (user_id)),
    'choseSameDay', (select count(*) from chose c join firsts f using (user_id) where c.day = f.day),
    'week1Of', (select count(*) from weeks where age >= 7),
    'week1', (select count(*) from weeks where age >= 7 and w1),
    'week2Of', (select count(*) from weeks where age >= 14),
    'week2', (select count(*) from weeks where age >= 14 and w2),
    'week4Of', (select count(*) from weeks where age >= 28),
    'week4', (select count(*) from weeks where age >= 28 and w4),
    -- Pessoas ativas em cada semana, da mais antiga para a atual (até 12).
    'activeByWeek', (select coalesce(jsonb_agg(people order by week desc), '[]') from (
      select (t.day - a.day) / 7 as week, count(distinct a.user_id) as people from active a, today t where t.day - a.day < 84 group by 1) w),
    'daysPerWeek', (select percentile_cont(0.5) within group (order by days_per_week) from rhythm),
    'visitDays', (select count(*) from visits),
    'visitDaysNoPack', (select count(*) from visits v where not exists (
      select 1 from events e where e.user_id = v.user_id and e.day = v.day and e.action = 'pacote')),
    'wasAway', (select count(*) from away where was_away),
    'cameBack', (select count(*) from away where came_back),
    'packsOpened', (select count(*) from packs),
    -- Os abertos mais os que estão guardados. O que passou do limite de 7 não conta.
    'packsReceived', (select count(*) from packs) + (select coalesce(sum(p.ready), 0) from players p join firsts using (user_id)),
    'players', (select count(*) from players),
    'fullStock', (select count(*) from players where ready = 7),
    'redeemed', (select coalesce(sum(total), 0) from redeems),
    -- Barras cheias esperando, sem contar quem já tem todas as cartas.
    'fullBars', (select coalesce(sum(g.points / p_goal), 0) from user_progress g join players p using (user_id) where p.cards < cardinality(p_cards)),
    'daysToRedeem', (select percentile_cont(0.5) within group (order by r.day - f.day) from redeems r join firsts f using (user_id)),
    'medianCards', (select percentile_cont(0.5) within group (order by cards) from players),
    'finished', (select count(*) from finished),
    'daysToFinish', (select percentile_cont(0.5) within group (order by n.day - f.day) from finished n join firsts f using (user_id) where n.day >= f.day),
    'backAfterFinish', (select count(*) from finished n where exists (select 1 from events e where e.user_id = n.user_id and e.day > n.day)),
    'favorites', (select coalesce(jsonb_object_agg(card_id, total), '{}') from (
      select f.card_id, count(*) as total from user_favorites f join players using (user_id) where f.card_id = any (p_cards) group by 1) x),
    'changedLook', (select count(*) from user_profiles p join players using (user_id) where p.banner is not null or p.avatar is not null),
    'showcase', (select count(*) from user_profiles p join players using (user_id) where coalesce(p.showcase_card_id, p.showcase_left_id, p.showcase_right_id) is not null),
    'usesTitle', (select count(*) from user_profiles p join finished using (user_id) where p.title_id is not null),
    'arrangedAlbum', (select count(distinct a.user_id) from user_albums a join players using (user_id) where a.layout <> '{}'),
    'publicProfile', (select count(*) from user_profiles p join players using (user_id) where p.is_public),
    'counters', (select coalesce(jsonb_object_agg(name, total), '{}') from counters)
  );
$$;

-- Permissões: só o servidor do bot (service_role) ----------------------------------------

alter table public.user_progress enable row level security;
alter table public.user_rewards enable row level security;
alter table public.user_seen enable row level security;
alter table public.pack_log enable row level security;
alter table public.pack_log_totals enable row level security;
alter table public.daily_counts enable row level security;
alter table public.trades enable row level security;
revoke all on public.user_progress, public.user_rewards, public.user_seen, public.pack_log, public.pack_log_totals, public.daily_counts, public.trades from anon, authenticated;
grant select on public.user_progress, public.pack_log, public.pack_log_totals, public.daily_counts, public.trades to service_role;
grant select, insert on public.user_rewards, public.user_seen to service_role;

revoke all on function
  public.lock_people(text, text),
  public.has_spare(text, text),
  public.owns_card(text, text),
  public.packs_ready(integer, date, date, date),
  public.search_players(text),
  public.list_players(integer, integer),
  public.open_pack(text, text, text[], text, text, text, integer, integer, boolean),
  public.set_target(text, text, text),
  public.redeem_target(text, text, integer, integer, text, text, text),
  public.redeem_item(text, text, integer, integer),
  public.offer_trade(text, text, text, integer, text, jsonb),
  public.find_trade(text, text),
  public.propose_trade(text, text, text, text, jsonb),
  public.confirm_trade(text, integer, integer, text, jsonb),
  public.close_trade(text, integer, text, text),
  public.set_trades_on(text, boolean, text),
  public.trade_barrier(text, text, jsonb),
  public.trade_seen(text),
  public.delete_user_data(text),
  public.log_visit(text, text),
  public.grant_card(text, text, text),
  public.revoke_card(text, text, text, text),
  public.reset_collections(text, text[], boolean, integer, text[]),
  public.restore_collections(jsonb, boolean),
  public.clean_pack_log(text),
  public.count_events(text, jsonb),
  public.app_metrics(text, date, date, text[], integer, text[])
from public, anon, authenticated;
grant execute on function
  public.search_players(text),
  public.list_players(integer, integer),
  public.open_pack(text, text, text[], text, text, text, integer, integer, boolean),
  public.set_target(text, text, text),
  public.redeem_target(text, text, integer, integer, text, text, text),
  public.redeem_item(text, text, integer, integer),
  public.offer_trade(text, text, text, integer, text, jsonb),
  public.find_trade(text, text),
  public.propose_trade(text, text, text, text, jsonb),
  public.confirm_trade(text, integer, integer, text, jsonb),
  public.close_trade(text, integer, text, text),
  public.set_trades_on(text, boolean, text),
  public.trade_barrier(text, text, jsonb),
  public.trade_seen(text),
  public.delete_user_data(text),
  public.log_visit(text, text),
  public.grant_card(text, text, text),
  public.revoke_card(text, text, text, text),
  public.reset_collections(text, text[], boolean, integer, text[]),
  public.restore_collections(jsonb, boolean),
  public.clean_pack_log(text),
  public.count_events(text, jsonb),
  public.app_metrics(text, date, date, text[], integer, text[])
to service_role;

-- Trocas com confirmação dos dois lados e espera de 5 segundos (igual à 013_trocas_dupla_confirmacao.sql).
alter table public.trades
  add column if not exists from_ok boolean not null default false,
  add column if not exists to_ok boolean not null default false,
  add column if not exists ready_at timestamptz,
  add column if not exists from_seen boolean not null default true;

-- Propõe a carta. O código fica preso a esta pessoa até ela desistir. As confirmações começam do zero.
create or replace function public.propose_trade(p_user_id text, p_code text, p_card_id text, p_timezone text, p_rules jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trade public.trades%rowtype;
  v_barrier text;
begin
  select * into v_trade from find_trade(p_user_id, p_code);
  perform lock_people(p_user_id, v_trade.from_id);
  perform 1 from public.trades as t where t.id = v_trade.id for update;
  -- De novo, agora com a trava: outra pessoa pode ter usado o código neste instante.
  select * into v_trade from find_trade(p_user_id, p_code);

  v_barrier := trade_barrier(p_user_id, p_timezone, p_rules);
  if v_barrier is not null then raise exception using errcode = 'P0001', message = v_barrier; end if;
  if trade_barrier(v_trade.from_id, p_timezone, p_rules) is not null then raise exception using errcode = 'P0001', message = 'OTHER_CANNOT'; end if;
  if p_card_id = v_trade.from_card then raise exception using errcode = 'P0001', message = 'SAME_CARD'; end if;
  if not has_spare(p_user_id, p_card_id) or not has_spare(v_trade.from_id, v_trade.from_card) then
    raise exception using errcode = 'P0001', message = 'NO_SPARE';
  end if;
  update public.trades as t set status = 'aberta', to_id = null, to_card = null, from_ok = false, to_ok = false, ready_at = null
   where t.to_id = p_user_id and t.id <> v_trade.id
     and (t.status = 'recusada' or (t.status = 'proposta' and t.expires_at <= now()));
  if exists (select 1 from public.trades as t where t.to_id = p_user_id and t.id <> v_trade.id and t.status = 'proposta') then
    raise exception using errcode = 'P0001', message = 'ALREADY_PROPOSED';
  end if;

  update public.trades as t
     set status = 'proposta', to_id = p_user_id, to_card = p_card_id, proposal = t.proposal + 1,
         from_ok = false, to_ok = false, ready_at = null
   where t.id = v_trade.id;
  return v_trade.id;
end;
$$;

-- Uma das pessoas confirma (p_ok = true) ou desfaz a confirmação (false). p_proposal: a proposta que estava na tela.
-- Com os dois confirmados, começa a espera de p_seconds. Devolve quantos milissegundos faltam (null = ainda não).
create or replace function public.set_trade_ok(p_user_id text, p_trade_id integer, p_proposal integer, p_ok boolean, p_seconds integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trade public.trades%rowtype;
begin
  select * into v_trade from public.trades as t where t.id = p_trade_id and p_user_id in (t.from_id, t.to_id);
  if v_trade.id is null then raise exception using errcode = 'P0001', message = 'CANCELLED'; end if;
  perform lock_people(v_trade.from_id, v_trade.to_id);
  select * into v_trade from public.trades as t where t.id = p_trade_id and p_user_id in (t.from_id, t.to_id) for update;
  if v_trade.id is null or v_trade.status <> 'proposta' or v_trade.expires_at <= now() then
    raise exception using errcode = 'P0001', message = 'CANCELLED';
  end if;
  if v_trade.proposal is distinct from p_proposal then raise exception using errcode = 'P0001', message = 'CHANGED'; end if;
  -- Só confirma quem ainda tem a repetida que vai dar.
  if p_ok and not has_spare(p_user_id, case when v_trade.from_id = p_user_id then v_trade.from_card else v_trade.to_card end) then
    raise exception using errcode = 'P0001', message = 'NO_SPARE';
  end if;

  if v_trade.from_id = p_user_id then v_trade.from_ok := p_ok; else v_trade.to_ok := p_ok; end if;
  -- A espera começa quando os dois confirmam, e para se alguém desfizer. Confirmar de novo não reinicia a contagem.
  if v_trade.from_ok and v_trade.to_ok then
    v_trade.ready_at := coalesce(v_trade.ready_at, now() + make_interval(secs => greatest(p_seconds, 0)));
  else
    v_trade.ready_at := null;
  end if;
  update public.trades as t set from_ok = v_trade.from_ok, to_ok = v_trade.to_ok, ready_at = v_trade.ready_at where t.id = v_trade.id;
  return case when v_trade.ready_at is null then null
              else greatest(0, ceil(extract(epoch from (v_trade.ready_at - now())) * 1000))::integer end;
end;
$$;

-- Conclui a troca quando os dois confirmaram e a espera acabou. Pode ser chamada por qualquer lado ou pelo
-- próprio servidor: só a primeira chamada troca as cartas.
-- Devolve: DONE (trocou agora), ALREADY (já estava feita), WAIT (ainda não), ou o motivo de não dar
-- (as confirmações voltam para "não", e nada muda).
create or replace function public.finish_trade(p_trade_id integer, p_timezone text, p_rules jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trade public.trades%rowtype;
  v_problem text;
  v_moved integer;
begin
  select * into v_trade from public.trades as t where t.id = p_trade_id;
  if v_trade.id is null then return 'CANCELLED'; end if;
  perform lock_people(v_trade.from_id, v_trade.to_id);
  select * into v_trade from public.trades as t where t.id = p_trade_id for update;
  if v_trade.status = 'feita' then return 'ALREADY'; end if;
  if v_trade.status <> 'proposta' or v_trade.from_id is null or v_trade.to_id is null then return 'CANCELLED'; end if;
  if not (v_trade.from_ok and v_trade.to_ok) or v_trade.ready_at is null or v_trade.ready_at > now() then return 'WAIT'; end if;

  v_problem := case
    when v_trade.expires_at <= now() then 'CANCELLED'
    when trade_barrier(v_trade.from_id, p_timezone, p_rules) is not null or trade_barrier(v_trade.to_id, p_timezone, p_rules) is not null then 'OTHER_CANNOT'
    when not has_spare(v_trade.from_id, v_trade.from_card) or not has_spare(v_trade.to_id, v_trade.to_card) then 'NO_SPARE'
  end;
  if v_problem is not null then
    update public.trades as t set from_ok = false, to_ok = false, ready_at = null where t.id = v_trade.id;
    return v_problem;
  end if;

  update public.user_cards as c set card_count = c.card_count - 1
   where (c.user_id, c.card_id) in ((v_trade.from_id, v_trade.from_card), (v_trade.to_id, v_trade.to_card)) and c.card_count >= 2;
  get diagnostics v_moved = row_count;
  if v_moved <> 2 then raise exception using errcode = 'P0001', message = 'NO_SPARE'; end if;
  -- Quem recebe pode já ter a carta: aí ganha mais uma cópia. Carta que chega por troca não dá ponto na barra.
  insert into public.user_cards as c (user_id, card_id, card_count, user_name, display_name)
  select d.user_id, case when d.user_id = v_trade.from_id then v_trade.to_card else v_trade.from_card end, 1, d.user_name, d.display_name
    from public.user_daily_pack as d where d.user_id in (v_trade.from_id, v_trade.to_id)
  on conflict (user_id, card_id) do update set card_count = c.card_count + 1, last_obtained_at = now();
  get diagnostics v_moved = row_count;
  if v_moved <> 2 then raise exception using errcode = 'P0001', message = 'NO_SPARE'; end if;
  -- Se a carta que chegou era a escolhida na barra, a escolha é limpa.
  update public.user_progress as g set target_card_id = null
   where (g.user_id, g.target_card_id) in ((v_trade.from_id, v_trade.to_card), (v_trade.to_id, v_trade.from_card));
  update public.trades as t
     set status = 'feita', code = null, expires_at = null, ready_at = null, from_seen = false, to_seen = false,
         day = (now() at time zone p_timezone)::date
   where t.id = v_trade.id;
  return 'DONE';
end;
$$;

-- Encerra ou devolve uma troca que ainda não foi feita. p_action:
--   cancelar  quem ofereceu desiste      recusar   quem ofereceu não quis a carta (até 5 propostas por código)
--   desistir  quem propôs desiste, e o código volta a valer para qualquer pessoa
-- Devolve o ID da outra pessoa, ou null.
create or replace function public.close_trade(p_user_id text, p_trade_id integer, p_action text, p_timezone text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trade public.trades%rowtype;
  v_owner boolean;
begin
  select * into v_trade from public.trades as t where t.id = p_trade_id and p_user_id in (t.from_id, t.to_id);
  perform lock_people(p_user_id, coalesce(case when v_trade.from_id = p_user_id then v_trade.to_id else v_trade.from_id end, p_user_id));
  select * into v_trade from public.trades as t where t.id = p_trade_id and p_user_id in (t.from_id, t.to_id) for update;
  v_owner := v_trade.from_id = p_user_id;
  if v_trade.id is null or v_trade.status in ('feita', 'cancelada')
     or v_owner is distinct from (p_action in ('cancelar', 'recusar'))
     or (p_action = 'recusar' and v_trade.status <> 'proposta') then
    raise exception using errcode = 'P0001', message = 'CANCELLED';
  end if;
  if p_action = 'desistir' then
    update public.trades as t set status = 'aberta', to_id = null, to_card = null, from_ok = false, to_ok = false, ready_at = null where t.id = v_trade.id;
  elsif p_action = 'recusar' and v_trade.proposal < 5 then
    update public.trades as t set status = 'recusada', to_card = null, from_ok = false, to_ok = false, ready_at = null where t.id = v_trade.id;
  else
    update public.trades as t
       set status = 'cancelada', code = null, from_ok = false, to_ok = false, ready_at = null, day = (now() at time zone p_timezone)::date
     where t.id = v_trade.id;
  end if;
  return case when v_owner then v_trade.to_id else v_trade.from_id end;
end;
$$;

-- Liga ou desliga as trocas da própria pessoa. Desligar cancela a oferta e a proposta abertas.
create or replace function public.set_trades_on(p_user_id text, p_on boolean, p_timezone text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null or p_user_id !~ '^[0-9]{1,20}$' then
    raise exception using errcode = '22023', message = 'INVALID_DISCORD_USER_ID';
  end if;
  perform lock_people(p_user_id, null);
  insert into public.user_profiles (user_id, trades_on) values (p_user_id, p_on)
  on conflict (user_id) do update set trades_on = excluded.trades_on;
  if not p_on then
    update public.trades as t set status = 'aberta', to_id = null, to_card = null, from_ok = false, to_ok = false, ready_at = null
     where t.to_id = p_user_id and t.status in ('proposta', 'recusada');
    update public.trades as t
       set status = 'cancelada', code = null, from_ok = false, to_ok = false, ready_at = null, day = (now() at time zone p_timezone)::date
     where t.from_id = p_user_id and t.status in ('aberta', 'proposta', 'recusada');
  end if;
end;
$$;

-- Os dois lados já viram o resultado da troca (quem ofereceu: from_seen; quem propôs: to_seen).
create or replace function public.trade_seen(p_user_id text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.trades as t set to_seen = true where t.to_id = p_user_id and t.status in ('feita', 'cancelada') and not t.to_seen;
  update public.trades as t set from_seen = true where t.from_id = p_user_id and t.status = 'feita' and not t.from_seen;
$$;

revoke all on function
  public.set_trade_ok(text, integer, integer, boolean, integer),
  public.finish_trade(integer, text, jsonb)
from public, anon, authenticated;
grant execute on function
  public.set_trade_ok(text, integer, integer, boolean, integer),
  public.finish_trade(integer, text, jsonb)
to service_role;

-- Faz a API do Supabase enxergar as novidades na hora.
notify pgrst, 'reload schema';
