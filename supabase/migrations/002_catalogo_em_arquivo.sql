-- Migração para projetos que já rodaram a versão anterior do schema.
-- O catálogo de cartas sai do banco e passa a viver em catalog/cards.json.
--
-- ANTES de rodar: se você já cadastrou cartas em public.cards, copie-as para
-- catalog/cards.json. Esta consulta gera as entradas prontas para colar em "cards":
--
--   select json_agg(json_build_object(
--     'id', id,
--     'name', name,
--     'rarity', 'comum',            -- ajuste para um id de "rarities"
--     'image', regexp_replace(image_url, '^.*/object/public/[^/]+/', ''),
--     'sticker', sticker_id,
--     'active', active
--   ) order by name)
--   from public.cards;

-- 1. As cartas obtidas deixam de depender da tabela cards.
alter table public.user_cards
  drop constraint if exists user_cards_card_id_fkey;

-- 2. A função antiga sorteava a partir de public.cards.
drop function if exists public.open_daily_pack(text, text);

-- 3. Bucket público para as imagens (se ainda não existir).
insert into storage.buckets (id, name, public)
values ('cards', 'cards', true)
on conflict (id) do update set public = true;

-- 4. Nova função: o bot sorteia a partir do catálogo e o banco só registra.
create or replace function public.claim_daily_pack(
  p_discord_user_id text,
  p_timezone text,
  p_card_ids text[]
)
returns date
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claim_day date;
begin
  if p_discord_user_id is null or p_discord_user_id !~ '^[0-9]{1,20}$' then
    raise exception using errcode = '22023', message = 'INVALID_DISCORD_USER_ID';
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

  perform pg_advisory_xact_lock(0, hashtext(p_discord_user_id));

  v_claim_day := (now() at time zone p_timezone)::date;

  insert into public.daily_pack_claims (discord_user_id, claim_day)
  values (p_discord_user_id, v_claim_day)
  on conflict (discord_user_id, claim_day) do nothing;

  if not found then
    raise exception using errcode = 'P0001', message = 'PACK_ALREADY_OPENED';
  end if;

  if exists (
    select 1
      from public.user_cards as owned
     where owned.discord_user_id = p_discord_user_id
       and owned.card_id = any (p_card_ids)
  ) then
    raise exception using errcode = 'P0001', message = 'CARD_ALREADY_OWNED';
  end if;

  insert into public.user_cards (discord_user_id, card_id)
  select p_discord_user_id, id from unnest(p_card_ids) as id;

  return v_claim_day;
end;
$$;

revoke all on function public.claim_daily_pack(text, text, text[]) from public, anon, authenticated;
grant execute on function public.claim_daily_pack(text, text, text[]) to service_role;
grant select, insert on public.user_cards, public.daily_pack_claims to service_role;

-- 5. Depois de conferir que catalog/cards.json tem todas as cartas, apague a tabela antiga:
-- drop table if exists public.cards;
