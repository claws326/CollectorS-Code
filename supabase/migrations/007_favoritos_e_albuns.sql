-- Favoritos e arrumação dos álbuns.
-- Rode DEPOIS da 006, no SQL Editor do Supabase, de uma vez (tudo numa transação).
--
-- • user_favorites: lista de favoritos de cada pessoa (sem limite). Uma linha por pessoa + carta.
-- • card_favorite_counts: quantas pessoas favoritaram cada carta.
-- • toggle_favorite: marca/desmarca numa única chamada (só cartas que a pessoa tem).
-- • user_albums: como cada pessoa arrumou cada álbum (posição e tamanho das cartas).

begin;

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
  updated_at timestamptz not null default now(),
  primary key (user_id, album_id)
);

-- Permissões ------------------------------------------------------------------

alter table public.user_favorites enable row level security;
alter table public.user_albums enable row level security;

revoke all on public.user_favorites, public.user_albums, public.card_favorite_counts from anon, authenticated;
grant select, insert, delete on public.user_favorites to service_role;
grant select, insert, update, delete on public.user_albums to service_role;
grant select on public.card_favorite_counts to service_role;

revoke all on function public.toggle_favorite(text, text) from public, anon, authenticated;
grant execute on function public.toggle_favorite(text, text) to service_role;

commit;
