-- APAGA, de todas as cartas já ganhas, o número e o nome do servidor do Discord de onde cada uma veio. NÃO TEM VOLTA.
--
-- É opcional: a CollectorS funciona igual com ou sem isto. O jogo não usa nem grava mais esses dados desde a 011.
-- Não apaga cartas, quantidades, datas nem pessoas.
-- Rode uma vez, no SQL Editor do Supabase, só depois da 011 e com o bot já atualizado.

update public.user_cards
set guild_id = null, guild_name = null
where guild_id is not null or guild_name is not null;
