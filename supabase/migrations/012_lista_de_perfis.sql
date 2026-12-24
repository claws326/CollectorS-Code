-- Lista de perfis abertos, embaixo da busca de pessoas do site.
-- Rode DEPOIS da 011, no SQL Editor do Supabase, de uma vez. Não apaga nada e pode ser rodada mais de uma vez.
--
-- • list_players: nomes de quem abriu o perfil, em ordem alfabética, de pouco em pouco.
--   Quem deixou o perfil fechado nunca aparece (mesma regra da search_players).
--   A ordem é pelo nome, e não por quem jogou por último, para a lista não mostrar quem está ativo agora.

begin;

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

revoke all on function public.list_players(integer, integer) from public, anon, authenticated;
grant execute on function public.list_players(integer, integer) to service_role;

-- Faz a API do Supabase enxergar a novidade na hora.
notify pgrst, 'reload schema';

commit;
