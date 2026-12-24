-- Trocas com confirmação dos dois lados e espera de 5 segundos.
-- Rode DEPOIS da 011 (e da 012), no SQL Editor do Supabase, de uma vez. Não apaga nada e pode ser rodada mais de uma vez.
--
-- Antes: só quem ofereceu confirmava, e a troca acontecia na hora.
-- Agora:
--   1. As duas pessoas confirmam (from_ok e to_ok). Cada lado fica verde na tela ao confirmar.
--   2. Quando os dois confirmaram, começa uma espera (ready_at = agora + 5 segundos). Nela, qualquer um ainda
--      pode desfazer a confirmação, e a espera para.
--   3. Passada a espera, finish_trade troca as cartas, tudo junto: ou as duas mudam de dono, ou nada muda.
--   Se a proposta mudar (outra carta), as duas confirmações voltam para "não".
--   Quem recebe pode já ter a carta (ganha mais uma cópia). Só não dá para trocar uma carta por ela mesma.
-- from_seen: quem ofereceu já viu o resultado (para a tela dele mostrar a carta que chegou).
--
-- • set_trade_ok, finish_trade: funções novas.
-- • propose_trade, close_trade, set_trades_on, trade_seen: trocadas para limpar as confirmações e avisar os dois lados.

begin;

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

commit;
