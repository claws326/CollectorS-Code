-- Troca a identificação de teste das cartas reais (exemplo-*) pela definitiva (carta-00N),
-- em tudo o que está salvo: coleções, favoritos, mostruário e arrumação dos álbuns.
-- Rode no SQL Editor do Supabase, de uma vez, com o bot PARADO. Pode rodar de novo sem problema.
--
--   exemplo-brasa   → carta-001 (Jabbleblashe)
--   exemplo-mare    → carta-002 (Laharpes)
--   exemplo-folha   → carta-003 (Starknol)
--   exemplo-trovao  → carta-004 (Ouratum)
--   exemplo-eclipse → carta-005 (Zieti)
--
-- A carta de teste exemplo-aurora não muda: ela só foi desativada no cards.json.

begin;

create temporary table card_ids (old_id text primary key, new_id text not null) on commit drop;
insert into card_ids values
  ('exemplo-brasa', 'carta-001'),
  ('exemplo-mare', 'carta-002'),
  ('exemplo-folha', 'carta-003'),
  ('exemplo-trovao', 'carta-004'),
  ('exemplo-eclipse', 'carta-005');

-- 1. Coleções. Se a pessoa já tiver a carta com o id novo, as quantidades são somadas.
insert into public.user_cards as owned
  (user_id, display_name, card_id, card_count, user_name, guild_id, guild_name, first_obtained_at, last_obtained_at)
select c.user_id, c.display_name, m.new_id, c.card_count, c.user_name, c.guild_id, c.guild_name,
       c.first_obtained_at, c.last_obtained_at
  from public.user_cards as c
  join card_ids as m on m.old_id = c.card_id
on conflict (user_id, card_id) do update
  set card_count = owned.card_count + excluded.card_count,
      first_obtained_at = least(owned.first_obtained_at, excluded.first_obtained_at),
      last_obtained_at = greatest(owned.last_obtained_at, excluded.last_obtained_at);

delete from public.user_cards where card_id in (select old_id from card_ids);

-- 2. Favoritos
insert into public.user_favorites (user_id, card_id, created_at)
select f.user_id, m.new_id, f.created_at
  from public.user_favorites as f
  join card_ids as m on m.old_id = f.card_id
on conflict (user_id, card_id) do nothing;

delete from public.user_favorites where card_id in (select old_id from card_ids);

-- 3. Mostruário do perfil
update public.user_profiles as p
   set showcase_card_id = m.new_id
  from card_ids as m
 where p.showcase_card_id = m.old_id;

-- 4. Arrumação dos álbuns: troca só o nome das vagas; se a vaga nova já existir, ela vale.
update public.user_albums as a
   set layout = (
     select coalesce(jsonb_object_agg(coalesce(m.new_id, slot.key), slot.value order by m.new_id is null), '{}'::jsonb)
       from jsonb_each(a.layout) as slot
       left join card_ids as m on m.old_id = slot.key
   )
 where a.layout ?| (select array_agg(old_id) from card_ids);

commit;
