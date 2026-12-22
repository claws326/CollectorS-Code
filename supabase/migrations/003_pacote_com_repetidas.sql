-- Pacote com cartas repetidas: quando a pessoa tem quase todas as cartas,
-- o bot completa o pacote com cartas que ela já tem, em vez de recusar a abertura.
-- Rode no SQL Editor do Supabase (projetos que já rodaram schema.sql antes).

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

  -- Serializa aberturas da mesma pessoa (ex.: duplo clique perto da meia-noite).
  perform pg_advisory_xact_lock(0, hashtext(p_discord_user_id));

  v_claim_day := (now() at time zone p_timezone)::date;

  insert into public.daily_pack_claims (discord_user_id, claim_day)
  values (p_discord_user_id, v_claim_day)
  on conflict (discord_user_id, claim_day) do nothing;

  if not found then
    raise exception using errcode = 'P0001', message = 'PACK_ALREADY_OPENED';
  end if;

  insert into public.user_cards (discord_user_id, card_id)
  select p_discord_user_id, id from unnest(p_card_ids) as id
  on conflict (discord_user_id, card_id) do nothing;

  return v_claim_day;
end;
$$;
