-- 009 · Bucket de imagens privado (proteção das artes dos artistas)
--
-- Antes, o bucket "cards" era público: qualquer pessoa (ou robô) com o link conseguia baixar
-- as artes direto do Supabase. Agora ele é privado: só o servidor do bot, com a chave
-- service_role, lê as imagens. O site recebe as imagens pela rota /media do bot e o Discord
-- recebe as imagens como anexo das mensagens.
--
-- Rode no SQL Editor do Supabase. (O "npm run catalog:upload" também faz essa troca sozinho.)
-- Se o nome do bucket no .env (SUPABASE_STORAGE_BUCKET) não for "cards", troque abaixo.

update storage.buckets set public = false where id = 'cards';
