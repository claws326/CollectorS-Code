# CollectorS

Bot de cartas colecionáveis para Discord, com inventory interativo (página web e Discord Activity), álbuns que cada pessoa arruma do seu jeito, favoritos e cartas holográficas.

Feito com [Constatic](https://constatic-docs.vercel.app/pt/docs), discord.js, Supabase e Vite.

Documentação completa das funcionalidades: **`CollectorS - Funcionalidades.pdf`** (gerado de `docs/funcionalidades.html` com `npm run docs:pdf`).

## O que tem

| Onde | O quê |
| --- | --- |
| `/pacote` | Abre o pacote do dia: 3 cartas, reveladas uma a uma (da mais comum para a mais rara). Cartas holográficas chegam como **GIF animado**. Reinicia à meia-noite (`PACK_TIME_ZONE`). Cada carta tem os botões **⭐ favoritar** (com o total de favoritos) e **📒 ver o álbum**. |
| `/colecao [usuario] [pagina]` | Mostra a coleção, com o progresso (`12/40 · 30%`), menus para **⭐ favoritar** e **📒 ver o álbum** de cada carta, e o botão **Abrir inventory**. Holográficas como **GIF animado** (até 8 MB de GIFs por página; o resto vai como imagem parada). |
| `/figurinha carta:<nome>` | Envia a figurinha vinculada a uma carta que a pessoa já tem. |
| `/apagar-dados` | Apaga tudo o que a plataforma guarda de quem usou o comando, depois de confirmar. |
| `/inventory` | Abre a **Activity**: inventory com o verso neutro das cartas que faltam, quantidade de cada carta, favoritos, holo que segue o mouse/toque/giroscópio, abertura do pacote animada e o **perfil**. |
| `/perfil [nome] [usuario]` | Mostra o perfil de alguém no Discord: imagem do Display (o banner fica só no `/banner`), descrição, título, progresso da coleção e dos álbuns. Com o perfil fechado, `/perfil`, `/banner`, `/display`, `/colecao` e `/pacote` respondem só para a própria pessoa, com o botão **📣 Mostrar no canal**. |
| `/banner nome:<pessoa>` / `/display nome:<pessoa>` | Só a imagem do banner ou do Display de alguém. Em `nome` vale o nome de usuário, o `@usuário`, o apelido ou a menção; as sugestões e a busca mostram só perfis abertos (`src/discord/alvo.ts`). No canal, carta especial não entra no Display. As imagens são montadas por `src/services/vitrine.ts` (cada carta passa por `marca.ts`) com o fundo e a estampa de `src/services/vitrine-desenho.ts`, uma cópia aproximada do CSS do site. |
| Página web | O mesmo inventory fora do Discord, com login pelo Discord (opcional, via `PUBLIC_URL`). |

**Pacotes e repetidas:** cada pessoa ganha 1 pacote por dia, e eles se acumulam até 7. Carta repetida vale 1 ponto, e 10 pontos (`pointsPerCard` no `cards.json`) dão uma carta escolhida entre as que faltam.

**Privacidade:** o perfil começa fechado e fora da busca. Em **⚙️ Configurações** dá para abrir o perfil e apagar os próprios dados.

**Prêmios:** completar um álbum libera um título e, se o álbum tiver `weather`, um clima no mostruário (`reward-title`, `reward-title-en` e `weather` no `cards.json`). Com `weather`, o campo opcional `weather-pieces` troca os emojis por imagens: lista de 1 a 8 nomes de arquivo (`.png`, `.webp` ou `.svg`, só letras, números, `-` e `_`) que ficam em `web/public/clima/` e vão para `web/dist/clima/` no build. A página encolhe cada uma para caber num quadrado (`background-size: contain`, em `web/src/clima.css`); o catálogo recusa nome inválido, repetido ou lista sem `weather`, e o terminal avisa se faltar o arquivo (`src/services/catalog.ts`). Exemplos neutros: `exemplo-circulo.svg` e `exemplo-estrela.svg`. Teste: `testes/clima.test.ts`. Com todas as cartas, a barra das repetidas libera dois itens de perfil, os fundos Lua Vermelha e Maré Alta (`src/services/itens.ts`).

**Trocas entre pessoas (ligadas desde 24/12/2026):** uma repetida por outra **da mesma raridade** (quem recebe pode já ter a carta e ganha mais uma cópia; só não vale trocar a carta por ela mesma), com um código passado por fora do app, na tela **🔁 Trocas** do menu. Ligam com `"trades": { "enabled": true }` no `cards.json` (já está), e cada pessoa ainda precisa ligar na própria conta. Os outros campos são `per-day`, `min-packs` e `min-days` (o `max-rarity-distance` saiu: a raridade tem que ser igual, `sameRarity` em `src/services/trocas.ts`). Confirmação em dois passos: as duas pessoas confirmam (`POST /api/trades/confirm` com `ok`, função `set_trade_ok`; o lado de quem confirmou fica verde) e, com as duas confirmadas, a troca acontece em 5 segundos (`finishSeconds`), nos quais qualquer uma pode cancelar. Quem conclui é `finish_trade`, chamada por um temporizador do servidor e, se ele reiniciar, pela próxima leitura da tela (`getTrades`). A tela confere a cada 2 segundos durante a confirmação (`web/src/trocas.ts`). Precisa da migração `013_trocas_dupla_confirmacao.sql`. Risco: público com menores; ainda não há denunciar nem bloquear. As regras estão na seção 3 do PDF.

**Cartas especiais:** `"special": true` no `cards.json`. Não saem em pacote; são entregues com `npm run carta:entregar`, junto com a moldura e o título do primeiro teste (`--so-carta` manda só a carta), e quem não tem não vê nada delas.

**Teste com colaboradores:** `npm run start:colaboradores` liga com as cartas de teste em imagem neutra (`npm run catalog:upload -- --neutras`) e 1 pacote por dia. Ele se recusa a ligar se alguma carta de teste ainda tiver a arte sem licença. No fim: `npm run teste:zerar` (faz cópia e zera), `npm run teste:restaurar` (volta atrás) e `npm run carta:entregar`. Os arquivos ficam em `dados-do-teste/`, fora do Git. O passo a passo está na seção 11 do PDF.

**Embeds do mesmo tamanho:** toda carta aparece no Discord em uma embed com a mesma largura e a mesma altura. A descrição ocupa sempre 2 linhas; se for maior, termina com "…" e o texto completo fica no inventory. Para mudar, veja `descriptionLines` em `src/discord/commands/helpers.ts` e `embedImageWidth` em `src/services/marca.ts`.

**Idiomas:** toda a plataforma está em português (pt-BR) e inglês. Na página/Activity, o idioma fica em **⚙️ Configurações** (menu da foto) e começa pelo do navegador. No Discord, o bot responde no idioma do Discord de quem usou o comando, e os comandos aparecem traduzidos para quem usa o Discord em inglês (`/pack`, `/collection`, `/profile`, `/sticker`). Textos em `web/src/i18n.ts` e `src/discord/i18n.ts`. O conteúdo do catálogo tem versão em inglês nos campos `-en` (`name-en` da raridade, `description-en` da carta, `title-en` e `description-en` do álbum).

**Favoritos:** cada pessoa tem sua lista, sem limite. A ⭐ marca e desmarca (clicar de novo tira dos favoritos), e o número ao lado é quantas pessoas favoritaram a carta. Só dá para favoritar cartas que você tem.

**Perfil:** aberto pela bolinha com a foto, no canto do inventory (menu com Inventory, Perfil, Álbuns, Procurar pessoas e Configurações). Começa fechado; quem abre pode ser visto pelos outros (pelo **🔎 Procurar pessoas** ou pelo `/perfil`), mas só a dona edita. O **🔎 Procurar pessoas** busca pelo nome de usuário, `@usuário` ou apelido do Discord (a própria pessoa sempre se acha, rota `GET /api/players`) e mostra embaixo a lista de perfis abertos em ordem alfabética: 8 nomes e "… ver mais" de 20 em 20 (`GET /api/players/list?from=N`, `listPlayers` em `src/services/profile.ts`, função `list_players` da 012). Não há envio de imagens.

O botão **🎨 Personalizar** abre uma aba lateral, com o perfil mudando na hora e nada salvo até tocar em **Salvar**. O menu tem dois níveis: **Coleção** (Display: disposição, cartas, fundo e estampa do Display; Álbuns: abre o álbum em tela cheia para arrumar e mudar o fundo) e **Perfil** (Fundo da página inteira, Título, Banner: fundo e estampa do banner, Descrição de até 100 caracteres, Foto: forma em ícone, moldura, cor de destaque e foto). O **🎨 Personalizar álbum**, ao lado da seção Álbuns, abre direto em Coleção → Álbuns. A cor de destaque aceita as 8 prontas ou qualquer cor pelo controle RGB (`web/src/cor.ts`: roda, brilho, `#rrggbb` e `R, G, B`). O **🎲 Me surpreenda** mistura o que a pessoa já tem. As peças ficam em `src/services/pecas.ts` (lista) e `web/src/pecas.css` (visual).

No banco, `look` (em `user_profiles`) guarda as peças e também `estampa-display` (estampa do Display; `"nenhuma"` = sem estampa; sem a chave, usa a do banner), `fundo-pagina` e `descricao`, lidos e conferidos por `src/services/perfil-dados.ts`. Não precisa de migração. A cor livre de destaque fica em `look.destaque` como `#rrggbb`. A descrição é texto livre, sem filtro de conteúdo (decisão do dono): só tira quebras de linha e caracteres invisíveis. Saíram a moldura Escamas (era item da barra), a moldura Cinco Cores (objetivo "uma carta de cada raridade") e a estampa Constelação; quem usava volta ao padrão.

O perfil tem duas seções, uma embaixo da outra:
- **Mostruário:** até 3 cartas entre as que a pessoa tem (uma carta, lado a lado ou pódio), sobre um fundo pronto ou uma cor.
- **Álbuns:** coleções menores, com um número fixo de vagas, definidas no `cards.json` (veja abaixo). No editor em tela cheia (Personalizar → Coleção → Álbuns), a pessoa arrasta as cartas para mudar de lugar, puxa o canto ↘ para mudar o tamanho e escolhe o fundo; **Salvar** grava e volta ao perfil, **Cancelar** volta ao menu. Na página do perfil, o álbum é só para ver. A página do álbum ocupa a largura do perfil (proporção 4:3), nada fica por cima das cartas, e tudo fica salvo na conta e se ajusta a qualquer tela.

Os fundos prontos ficam em `src/services/backgrounds.ts` (lista) e `web/src/backgrounds.css` (visual, classe `.bg--<id>`).

O pacote sorteia primeiro a raridade e depois a carta. Dentro da raridade, uma carta que a pessoa ainda não tem sai 3 vezes mais fácil, e um pacote nunca traz a mesma carta duas vezes. Pode vir repetida.

## Como os dados ficam guardados

- **Catálogo** (nome, raridade, arte, máscara, figurinha): arquivo [`catalog/cards.json`](catalog/cards.json), versionado com o código.
- **Supabase** guarda só:
  - **imagens** das cartas e das máscaras holográficas (Storage, bucket `cards`, **privado**);
  - **dados dos usuários**: cartas obtidas com a quantidade (`user_cards`), usuários com o dia do último pacote (`user_daily_pack`), favoritos (`user_favorites`), a arrumação e o fundo de cada álbum (`user_albums`), o perfil (`user_profiles`), pontos (`user_progress`), prêmios (`user_rewards`), o que já viu uma vez (`user_seen`) e um histórico de 90 dias só com ID, dia e ação (`pack_log`). O servidor de onde a carta veio não é mais gravado.

Os GIFs holográficos são gerados pelo bot e ficam em cache local (`.cache/holo`), não no banco.

### Por que Supabase

Recomendo o Supabase, que já está no projeto: o plano gratuito tem um banco Postgres e um Storage de arquivos no mesmo lugar, com painel web para ver os dados. Os limites do plano gratuito mudam com o tempo; confira em <https://supabase.com/pricing>. Hoje eles são da ordem de 500 MB de banco e 1 GB de arquivos, bem mais do que este bot usa.

Um cuidado: projetos gratuitos **pausam depois de uma semana sem uso**. Com o bot rodando e recebendo comandos isso não acontece; se pausar, basta reativar no painel.

## 1. Preparar o Supabase

1. Crie um projeto em <https://supabase.com>.
2. Abra o **SQL Editor** e execute [`supabase/schema.sql`](supabase/schema.sql). Ele cria as tabelas, a função `claim_daily_pack` e o bucket **privado** `cards` (veja [Proteção das artes](#proteção-das-artes)).
   - Já usava a versão antiga (com a tabela `cards` no banco)? Rode [`supabase/migrations/002_catalogo_em_arquivo.sql`](supabase/migrations/002_catalogo_em_arquivo.sql). O início do arquivo tem uma consulta que exporta suas cartas no formato do `cards.json`.
   - Projeto já existente? Rode também, em ordem, `004_quantidade_e_nomes.sql` (quantidade em `card_count`, nomes e servidor; já inclui a `003`) e `005_tabela_users.sql` (troca `daily_pack_claims` pela tabela `users`) e `006_renomear_user_daily_pack.sql` (renomeia `users` para `user_daily_pack`) e `007_favoritos_e_albuns.sql` (favoritos e arrumação dos álbuns) e `008_perfil.sql` (perfil e fundo dos álbuns) e `009_bucket_privado.sql` (fecha o bucket de imagens; o `npm run catalog:upload` também faz isso sozinho) e `010_ids_das_cartas.sql` (troca a identificação de teste das cartas reais, `exemplo-*`, por `carta-00N`; rode com o bot parado) e `011_plataforma.sql` (perfil fechado, apagar dados, histórico, pontos, pacotes guardados, prêmios, peças do perfil, trocas, medidas e comandos do teste; não apaga cartas, e o bot funciona sem ela, só sem essas novidades). Depois, `012_lista_de_perfis.sql` (função `list_players`: lista de perfis abertos embaixo da busca do site; sem ela a lista fica vazia) e `013_trocas_dupla_confirmacao.sql` (trocas com as duas confirmações e a espera de 5 segundos: `set_trade_ok` e `finish_trade`; sem ela ninguém confirma uma troca).
3. Em **Project Settings → API**, copie a **Project URL** e a chave **service_role** para o `.env`.

**Opcional, e sem volta:** `supabase/opcional/apagar-servidores-antigos.sql` apaga de qual servidor do Discord vieram as cartas antigas. O jogo não usa mais esse dado. O `npm run conferir` avisa se ainda há algum guardado.

A chave `service_role` ignora as políticas RLS: deixe-a só no `.env` do servidor, nunca no navegador nem no repositório.

## 2. Preparar o Discord

No [Developer Portal](https://discord.com/developers/applications), crie a aplicação **CollectorS**:

1. **Bot**: gere o token (`BOT_TOKEN`).
2. **General Information**: copie o **Application ID** (`DISCORD_CLIENT_ID`).
3. **OAuth2**: copie o **Client Secret** (`DISCORD_CLIENT_SECRET`). Em **Redirects**, adicione pelo menos um endereço. Pode ser `https://127.0.0.1` se você não for usar o login web. Para usar o login pelo navegador, adicione `{PUBLIC_URL}/auth/callback`.
4. **Activities → URL Mappings**: em `/` (Root Mapping), coloque o endereço público do servidor do bot **sem `https://`**. Exemplo: `sonaria.seudominio.com`.
5. **Activities → Settings**: ative **Enable Activities**. O Discord cria sozinho o comando de entrada (o botão "Iniciar" da Activity). O bot preserva esse comando ao registrar os outros (veja `src/services/entry-point.ts`).
6. **Installation**: convide o bot com os escopos `bot` e `applications.commands`, com permissão de enviar mensagens, embeds e anexos.

## 3. Rodar

**Não sabe em que passo está?** `npm run conferir` diz o que já está pronto e qual é o próximo comando. Ele só lê, não muda nada e não mostra nenhuma chave.

Requer Node.js 20.12 ou mais recente.

```powershell
Copy-Item .env.example .env   # preencha os valores
npm install
npm run catalog:examples      # gera 6 cartas de exemplo em catalog/images
npm run catalog:upload        # envia as imagens ao bucket e confere o catálogo
npm run build                 # compila o bot e a página
npm start
```

O processo sobe o bot **e** o servidor web na porta `PORT` (padrão `3000`). Abra <http://localhost:3000> para ver a página.

Durante o desenvolvimento:

```powershell
npm run dev        # bot + API (recarregue manualmente após mudanças)
npm run dev:web    # página com recarga automática em http://localhost:5173 (usa a API do npm run dev)
npm run check      # checagem de tipos do bot e da página
```

Com `GUILD_ID` preenchido, os comandos são registrados só nesse servidor, e aparecem na hora.

### Testar a Activity no seu PC

A Activity precisa de um endereço **https** público. O jeito mais rápido e gratuito é um túnel do Cloudflare:

```powershell
winget install Cloudflare.cloudflared
cloudflared tunnel --url http://localhost:3000
```

Copie o endereço `xxxx.trycloudflare.com` para o **Root Mapping** (passo 2.4) e use `/inventory` no Discord. O endereço muda a cada execução; para um fixo, crie um túnel nomeado com um domínio seu.

## 4. Adicionar cartas

1. Coloque a **arte** em `catalog/images/` (PNG ou WebP). Pode ser só a ilustração: a borda é colocada automaticamente e a arte preenche a carta. A carta tem proporção 5:7 (ex.: 630×882); artes com outra proporção têm as pontas cortadas, e o campo `focus` escolhe que parte manter.
2. Opcional: crie a **máscara holográfica** `nome.mask.png`, do mesmo tamanho da arte e em tons de cinza. **Branco brilha, preto não.** O holo fica só na arte: a borda, a faixa do nome e os textos nunca brilham (`maskWithArt` em `src/services/frame.ts`; o teste `testes/moldura.test.ts` confere). Sem máscara, a arte inteira brilha; com ela, a máscara decide onde.
3. Adicione a carta em `catalog/cards.json`:

```json
{
  "id": "dragao-vermelho",
  "name": "Dragão Vermelho",
  "rarity": "lendaria",
  "image": "dragao.png",
  "mask": "dragao.mask.png",
  "description": "Guarda as montanhas de Sonaria.",
  "collection": "Montanhas",
  "artist": "Fulano"
}
```

4. Rode `npm run catalog:upload` e **reinicie o bot**.

O upload monta cada carta (arte + moldura + textos) e a máscara final, envia ao bucket e grava `catalog/gerado.json`, que o bot lê ao iniciar. Confira o resultado em `catalog/previews/` antes de abrir o Discord. Só as cartas que mudaram são montadas de novo, e as versões antigas são apagadas do bucket.

| Campo | Obrigatório | Descrição |
| --- | --- | --- |
| `id` | sim | Letras minúsculas, números, `-` e `_`. Use o próximo número livre (`carta-006`, `carta-007`…): quem ainda não tem a carta recebe o `id`, então ele não deve revelar o nome. **Não mude depois de publicada**: é o que fica salvo na coleção das pessoas. |
| `name` | sim | Nome exibido; precisa ser único. Também é escrito na moldura. |
| `rarity` | sim | Um `id` da lista `rarities` (define a cor da moldura). |
| `image` | sim | Arte em `catalog/images/`. |
| `mask` | não | Máscara holográfica da arte. |
| `description` | não | Texto da carta (até ~5 linhas). Sem descrição, a arte ocupa o espaço da caixa de texto. |
| `description-en` | não | Texto da carta em inglês (mostrado para quem usa a plataforma em inglês). |
| `collection` | não | Coleção da carta, mostrada embaixo do nome (no inventory e no Discord) e liga a carta a um álbum (veja abaixo). Vazio (`""`) = não mostra. |
| `artist` | sim, menos nas de teste | Quem desenhou a carta, mostrado embaixo da descrição. Com o desenho neutro (`--neutras`), o nome não aparece, porque o desenho não é da pessoa. O contrato com os artistas exige o crédito: sem ele, o `npm run catalog:upload` não envia nada e o bot avisa ao iniciar. |
| `frame` | não | `borda` (padrão: só a borda na cor da raridade e a arte preenchendo a carta, sem textos), `classica` (arte em janela + nome e caixa de texto), `arte-inteira` (a arte ocupa a carta e os textos ficam por cima) ou `nenhuma` (a imagem já é a carta pronta). Toda carta montada ganha uma faixa diagonal no canto superior esquerdo, na cor da borda e com sombra, com o `name` da carta escrito ao longo dela. |
| `focus` | não | Que parte da arte manter quando ela precisa ser cortada para caber na carta: `centro` (padrão), `topo`, `base` ou `auto` (o programa escolhe). |
| `holo` | não | Força ligar ou desligar o holo. Sem ele, vale o padrão da raridade. |
| `holo-type` | não | Efeito(s) holográfico(s), como classes de CSS: `"ouro"`, `"galaxia purpurina"`, `"brasa intenso"`. Sem ele, vale o `holo-type` da raridade (ou `arco-iris`). **Ignorado se o holo estiver desligado.** Veja a lista abaixo. |
| `sticker` | não | ID da figurinha do servidor, usado por `/figurinha`. |
| `test` | não | `true` = carta só de teste (arte sem licença). Só existe no modo de teste (`npm run start:teste` ou `npm run dev`); com `npm start` ela some do bot e do site. Não precisa de `artist`. **Troque a arte por uma licenciada antes de tirar o `test`.** |
| `special` | não | `true` = carta especial: não sai em pacote, só é entregue por comando (`npm run carta:entregar`). |
| `release` | não | Dia da estreia (`"2027-02-08"`). Antes dele, a carta fica escondida de todo mundo. Sem o campo, vale desde já. |
| `active` | não | `false` tira a carta dos pacotes, do inventory e dos álbuns, sem apagar de quem já tem. |

Para trocar ou renomear raridades, edite `rarities` em `cards.json`; a ordem da lista vai da mais comum para a mais rara. O campo `chance` diz quanto cada raridade sai no pacote em relação às outras (hoje 50, 25, 15, 7 e 3); raridade sem carta ativa não conta, e a chance dela é repartida. O sorteio fica em `src/services/sorteio.ts` e as chances aparecem na tela do pacote.

### Álbuns

Cada álbum fica na lista `albums` do `cards.json`. As cartas dele são as cartas ativas com o mesmo `collection`, na ordem do catálogo:

```json
"albums": [
  { "id": "doces", "title": "Doces de Sonaria", "collection": "Doces", "size": 8, "description": "Criaturas açucaradas." }
],
"cards": [
  { "id": "carta-001", "name": "Jabbleblashe", "collection": "Doces", ... }
]
```

| Campo | Obrigatório | Descrição |
| --- | --- | --- |
| `id` | sim | Letras minúsculas, números, `-` e `_`. **Não mude depois de publicado**: a arrumação das pessoas fica salva por ele. |
| `title` | sim | Nome do álbum. |
| `title-en` | não | Nome do álbum em inglês. |
| `collection` | sim | Valor do campo `collection` das cartas que entram no álbum. |
| `size` | sim | Número de vagas (1 a 200). Vagas sem carta aparecem como **Em breve**. Precisa ser maior ou igual ao número de cartas da coleção; se não for, o bot avisa ao iniciar. |
| `description` | não | Texto mostrado embaixo do título. |
| `description-en` | não | Texto em inglês. |

### Efeitos holográficos

O campo `holo-type` aceita uma ou mais palavras, na carta ou na raridade (padrão das cartas dela):

```json
"rarities": [
  { "id": "lendaria", "name": "Lendária", "symbol": "★★", "color": "#f09700", "holo": true, "holo-type": "lendario" }
],
"cards": [
  { "id": "fenix", "rarity": "lendaria", "holo-type": "brasa purpurina", ... },
  { "id": "slime", "rarity": "comum", "holo": false, "holo-type": "ouro", ... }
]
```

Na `slime`, o `"holo": false` desliga o holo e o `holo-type` é ignorado. O mesmo vale quando a raridade tem `"holo": false` e a carta não diz `"holo": true`.

| Palavra | Tipo | Efeito |
| --- | --- | --- |
| `arco-iris` | efeito | Faixa diagonal com todas as cores e um brilho passando (padrão) |
| `prisma` | efeito | Leque de cores circular, como verso de CD |
| `purpurina` | efeito | Pontinhos brilhantes piscando |
| `cristal` | efeito | Facetas geométricas que acendem |
| `ouro`, `prata`, `ouro-rose` | efeito | Metálicos, com reflexo |
| `galaxia` | efeito | Nebulosa roxa/azul |
| `brasa` | efeito | Calor laranja com faíscas subindo |
| `gelo` | efeito | Azul claro com geada |
| `agua` | efeito | Reflexo de piscina (cáusticas) |
| `eletrico` | efeito | Amarelo/ciano com raios piscando |
| `natureza` | efeito | Verde, luz entre folhas e folhinhas caindo |
| `sombra` | efeito | Roxo escuro com névoa |
| `glitch` | efeito | Tela antiga: linhas, cores separadas e falhas |
| `aquarela` | efeito | Manchas de cor suaves |
| `pulso` | modificador | O brilho pulsa devagar |
| `suave`, `intenso` | modificador | Holo mais fraco / mais forte |
| `lendario` | combinação | `ouro` + `purpurina` + `intenso` |

Os efeitos se somam na ordem escrita; acentos e maiúsculas não importam (`"Galáxia"` funciona). Palavras desconhecidas impedem o bot de iniciar, com a lista das válidas.

Os efeitos são configurados em dois arquivos, com os mesmos nomes:

- **`src/holo/efeitos.ts`**: o GIF do Discord. Cada efeito é uma lista de camadas (`src/holo/camadas.ts`) com cores e forças ajustáveis; ali também ficam os modificadores e as combinações.
- **`web/src/holo.css`**: o inventory/Activity. Cada efeito é a classe `.holo--<nome>`, com as camadas `::before` e `::after`.

Para ver os GIFs sem abrir o Discord: `npm run holo:preview` (todos) ou `npm run holo:preview -- ouro galaxia` (alguns). O resultado fica em `catalog/previews/holo/`. Depois de mudar os efeitos, reinicie o bot; se mudou o CSS, rode `npm run build:web`.

As cartas `exemplo-*` são só de teste. A única que resta no catálogo (`exemplo-aurora`) está desativada com `"active": false`.

**Cartas de teste:** as marcadas com `"test": true` (hoje, todas: `carta-001` a `carta-005`) usam artes sem licença e não podem ir ao público. Para testar com elas, use `npm run start:teste` com `GUILD_ID` de um servidor fechado e sem divulgar o endereço do túnel. No modo de teste também dá para abrir pacotes sem esperar o dia virar. O `npm start` é o modo do lançamento, com 1 pacote por dia: nele, o pacote só abre quando houver pelo menos 3 cartas licenciadas.

## Proteção das artes

As artes das cartas são protegidas por contrato com os artistas: **nenhuma inteligência artificial pode analisar, estudar ou reproduzir essas imagens.** A plataforma tem estas proteções:

| Proteção | O que faz, em palavras simples | Onde fica |
| --- | --- | --- |
| **Bucket privado** | As imagens no Supabase não têm mais link público. Só o bot, com a chave secreta, consegue baixá-las. O site recebe as imagens pelo próprio bot (`/media`) e o Discord recebe as imagens como **anexo** da mensagem. | `src/services/supabase.ts`, `scripts/enviar-imagens.ts`, `supabase/migrations/009_bucket_privado.sql` |
| **Login e links temporários** | A lista de cartas e as imagens só abrem para quem entrou com o Discord. Cada pessoa recebe a imagem e os textos só das cartas que tem (e das que aparecem no perfil de quem ela visita). O link de cada imagem só funciona para quem o recebeu, dentro da página, e vence em 6 a 12 horas. | `src/web/links.ts`, `src/web/server.ts` |
| **Só versões reduzidas no site** | O navegador recebe cópias menores (320 e 480 pixels de largura), nunca a carta em tamanho cheio nem a arte original. Elas ficam só na memória da página, sem cópia no disco. | `src/web/imagens.ts` |
| **Sem "salvar imagem"** | As cartas são desenhadas na página em vez de abertas por um link, e o botão direito, o toque longo e o arrastar ficam desligados em cima delas. | `web/src/media.ts` |
| **Cópia pequena no Discord** | As mensagens do bot levam só uma cópia pequena da carta (240×336), inclusive nos GIFs e nas imagens do Display. Desde 23/12/2026 ela vai **sem marca-d'água escrita**, por decisão do dono (o contrato não exige marca). Ao mudar o tamanho, aumente `watermarkVersion` para refazer os GIFs. | `src/services/marca.ts` |
| **Artes fora do Git** | As artes originais e as máscaras não entram no histórico do código. | `.gitignore` |
| **Bloqueio de robôs de IA** | Robôs de IA conhecidos (do ChatGPT, Claude, Gemini, Meta, Perplexity, Common Crawl e outros) recebem **"acesso negado"** ao tentar abrir qualquer parte do site, inclusive as imagens. Funciona com qualquer túnel, até o `trycloudflare`. | `src/web/protecao.ts` (lista `aiBots`) |
| **robots.txt** | O endereço `/robots.txt` avisa a todos os robôs (de IA e de busca) que eles não podem ler o site. | `src/web/protecao.ts` |
| **Marcações "noai"** | Todas as páginas e imagens levam os avisos `noai`, `noimageai` e `noindex` (não usar para IA, não mostrar em buscadores) e a **reserva de mineração de dados** (`tdm-reservation`, padrão europeu, também em `/.well-known/tdmrep.json`). | `src/web/protecao.ts`, `web/index.html` |
| **Sem cópia em intermediários** | As imagens são enviadas com `Cache-Control: private, no-store`: nem o navegador, nem o Cloudflare e outros intermediários guardam cópia delas. | `src/web/server.ts` |
| **Regras para o Claude** | O assistente de código (Claude Code) é proibido de abrir ou analisar as imagens do projeto, por instrução e por bloqueio técnico. | `CLAUDE.md`, `.claude/settings.json` |

**Como ativar:** depois de atualizar o código, rode `npm run build`, depois `npm run catalog:upload` (ele troca o bucket para privado), e reinicie o bot com `npm start`. Se preferir trocar o bucket à mão, rode `supabase/migrations/009_bucket_privado.sql` no SQL Editor.

**Bloquear um robô novo:** adicione o nome dele na lista `aiBots` em `src/web/protecao.ts` e reinicie o bot.

**Limites (o que essas proteções não impedem):**
- **Print e cópia técnica:** quem vê uma carta pode tirar um print, e alguém com conhecimento técnico consegue extrair a versão reduzida da página. Nenhum site consegue impedir isso.
- No chat do Discord, qualquer pessoa pode salvar a cópia pequena, e ela não tem marca-d'água.
- As figurinhas do servidor (`/figurinha`) são imagens enviadas ao Discord e ficam fora destas proteções.
- As artes originais (`catalog/images/`) não vão para o Git: guarde uma cópia de segurança com `npm run copia`.
- Um robô que **finge ser um navegador comum** não é reconhecido pelo nome. Para pegar esses, use as proteções do Cloudflare abaixo.
- Prints e cópias são cobertos pelos termos e pelo contrato.
- Mensagens do Discord enviadas **antes** do bucket ficar privado usavam o link antigo e podem ficar sem imagem.

### Proteções do Cloudflare (precisam de um domínio próprio)

O túnel rápido (`cloudflared tunnel --url ...`, endereço `trycloudflare.com`) **não tem painel de configuração**, então as proteções do painel do Cloudflare não valem nele. Para usá-las:

1. Tenha um domínio (por exemplo, `sonaria.com.br`) adicionado a uma conta gratuita do Cloudflare.
2. Crie um **túnel nomeado** apontando para `http://localhost:3000` (Cloudflare → Zero Trust → Networks → Tunnels).
3. No painel do domínio, em **Security → Bots** (ou **AI Crawl Control**), ligue **Block AI bots** / **Bloquear bots de IA**. Ligue também o **Bot Fight Mode**, que barra robôs que fingem ser navegadores.
4. Em **AI Crawl Control** (ou **Security → Bots**), ative o **robots.txt gerenciado** se quiser que o Cloudflare também publique a proibição.

Os nomes dos menus do Cloudflare mudam com o tempo; procure por "AI bots" no painel.

## Hospedagem 24/7

O bot e a página são um único processo Node que precisa ficar ligado, com um endereço https para a Activity. Opções gratuitas:

- **Seu PC + Cloudflare Tunnel**: zero custo, mas o bot só funciona com o PC ligado.
- **VM gratuita** (por exemplo, Oracle Cloud Always Free) com `npm start` e um túnel do Cloudflare ou um proxy reverso (Caddy) para o https.

Em qualquer opção, crie o `.env` no servidor e rode `npm run build && npm start`. A pasta `.cache/` pode ser apagada sem problema: os GIFs são gerados de novo.

## Cópia de segurança

Hoje, o código e as artes estão só neste computador. Com um HD externo ligado, crie uma pasta nele e rode:

```
npm run copia E:\Copias
```

Sai um arquivo só, com a data no nome: o código com todo o histórico, a pasta do catálogo com as artes originais e os dados do banco. No fim, o comando abre a cópia em outra pasta e confere arquivo por arquivo.

- **O `.env` não vai na cópia.** Guarde-o à parte, em lugar seguro, como um gerenciador de senhas. Se ele se perder, crie chaves novas nos painéis do Discord e do Supabase.
- A pasta `dados-do-teste` também não vai.
- **A cópia tem dados de pessoas e as artes originais.** Nunca coloque em pasta pública, na nuvem ou em grupo.
- **Guarde no máximo 30 dias.** Quem apaga os dados no app precisa sumir das cópias também. O comando mostra quais venceram, mas quem apaga é você.
- Ele só lê o projeto e o banco, e não envia nada.

**Como recuperar em outro computador** (o mesmo passo a passo vai dentro da cópia, em `LEIA-ME.txt`):

1. Instale o Git e o Node.js. Extraia a cópia em uma pasta nova: `tar -xf collectors-....tar.gz`.
2. Nessa pasta: `git clone codigo.bundle Plataform`.
3. Copie o conteúdo de `catalogo` para dentro de `Plataform/catalog`, por cima. Se existir `mudancas-sem-commit`, copie o conteúdo dela para dentro de `Plataform`, por cima.
4. Coloque o seu `.env` em `Plataform`. Lá dentro, rode `npm install` e depois `npm run conferir`.

Se o Supabase continua no ar, acabou. **Só se o banco também se perdeu:**

1. Crie um projeto novo no Supabase, rode `supabase/schema.sql` nele e troque as chaves no `.env`.
2. Crie a pasta `Plataform/dados-do-teste` e copie para ela o arquivo da pasta `banco` da cópia.
3. Tire quem apagou os dados depois da cópia: `npm run teste:esquecer <ID do Discord>`.
4. Rode `npm run copia:banco`. Ele cria um arquivo `devolver-....sql`: rode no SQL Editor e depois apague. Ele só aceita um banco vazio e grava tudo ou nada.
5. Rode `npm run catalog:upload` e `npm run conferir`.

## Estrutura

```
catalog/
  cards.json            catálogo de cartas e raridades
  gerado.json           cartas montadas no bucket (gerado pelo upload)
  images/               artes e máscaras originais (não vai para o Git)
  previews/             prévias das cartas montadas (não vai para o Git)
scripts/
  conferir.ts           diz em que passo está a instalação (npm run conferir); passos.ts tem as regras
  copia.ts              cópia de segurança (npm run copia); devolver-banco.ts recupera o banco (npm run copia:banco)
  copia-regras.ts       lista das tabelas e regras da cópia; banco.ts lê as tabelas
  numeros.ts            medidas do jogo, sem ID de ninguém (npm run numeros); relatorio.ts monta o texto
  zerar-teste.ts        fim do teste: cópia e zerar (npm run teste:zerar)
  restaurar-teste.ts    volta atrás a partir da cópia (npm run teste:restaurar)
  entregar-carta.ts     entrega ou tira carta especial (npm run carta:entregar / carta:desfazer)
  esquecer-pessoa.ts    tira uma pessoa das cópias (npm run teste:esquecer)
  gerar-exemplos.ts     cria cartas de exemplo
  enviar-imagens.ts     monta as cartas, envia ao Supabase e grava gerado.json
  holo-preview.ts       pré-visualiza os efeitos holográficos (GIF)
  gerar-documentacao.ts gera o PDF de funcionalidades (npm run docs:pdf)
testes/                 testes automáticos das regras (npm test)
docs/
  funcionalidades.html  ★ fonte do PDF de funcionalidades
src/
  holo/
    efeitos.ts          ★ configuração dos efeitos holográficos (holo-type)
    camadas.ts          peças usadas pelos efeitos do GIF
    render.ts           gera o GIF a partir dos efeitos
  discord/commands/     /pacote, /colecao, /figurinha, /inventory, /perfil, /banner, /display
  discord/telas.ts      mensagens do /perfil, /banner, /display e /colecao, e quem pode vê-las
  discord/alvo.ts       achar a pessoa pela menção ou pelo nome (@usuário), com sugestões
  discord/texto.ts      quebra e corte dos textos, para as embeds terem o mesmo tamanho
  discord/responders/   botões "Abrir inventory", ⭐ favoritar, 📒 ver álbum e 📣 mostrar no canal
  services/
    catalog-schema.ts   formato do cards.json
    catalog.ts          leitura do catálogo e das cartas montadas
    frame.ts            moldura: monta a carta e a máscara final
    collection.ts       coleção, pacote diário (gravação atômica)
    sorteio.ts          ★ sorteio do pacote: chance por raridade, sem repetir carta
    pacotes.ts          conta dos pacotes guardados (até 7)
    progresso.ts        pontos das repetidas e carta escolhida
    premios.ts          título e clima de quem completa um álbum
    resumo.ts           resumo do fim do pacote
    historico.ts        histórico sem nomes (90 dias) e números do jogo
    dados.ts            apagar os dados de uma pessoa
    banco.ts            deixa o código funcionar antes da migração 011
    favorites.ts        favoritos (marcar/desmarcar e totais)
    albums.ts           arrumação e fundo dos álbuns de cada pessoa
    profile.ts          perfil (banner, foto, mostruário) e busca de pessoas
    perfil-dados.ts     descrição, fundo da página e busca por @ (sem banco, testável)
    vitrine.ts          imagens do banner e do Display para o Discord (cartas em cópia pequena)
    vitrine-desenho.ts  ★ fundos e estampas em SVG para essas imagens (cópia do CSS)
    backgrounds.ts      ★ lista de fundos prontos
    pecas.ts            ★ peças do perfil: forma, cor, moldura, estampa e disposição
    itens.ts            itens de perfil para quem tem todas as cartas
    estreia.ts          data de estreia das cartas
    trocas.ts           regras das trocas entre pessoas (mesma raridade, duas confirmações, espera de 5 s)
    vistos.ts           o que a pessoa já viu uma vez (convite, cena, dica)
    cartas-especiais.ts entregar e tirar carta especial, zerar e restaurar
    teste-fechado.ts    arquivos da pasta dados-do-teste (período, participantes, cópias)
    marca.ts            cópia pequena das cartas para o Discord e largura das embeds
    holo.ts             busca as imagens e guarda o GIF holográfico em cache
    entry-point.ts      mantém o comando de entrada da Activity
  web/
    server.ts           API, proxy de imagens/avatares e arquivos da página
    protecao.ts         ★ proteção das artes: bloqueio de robôs de IA, robots.txt, noai
    links.ts            links temporários das imagens das cartas
    compactar.ts        página e catálogo compactados, para carregar mais rápido
    imagens.ts          versões reduzidas das cartas para o site
    auth.ts             OAuth2 do Discord (Activity e login web)
supabase/
  schema.sql            tabelas, função e bucket (privado)
  migrations/           mudanças para projetos que já existem (rodar em ordem)
web/                    página do inventory / Activity (Vite + TypeScript)
  src/profile.ts        perfil: banner, foto, mostruário e álbuns
  src/personalizar.ts   tela "Personalizar" (Coleção/Perfil), com a prévia e o editor de álbum
  src/cor.ts            controle de cor livre (roda, brilho, #rrggbb e R, G, B)
  src/pecas.ts, .css    ★ visual das peças do perfil
  src/foco.ts           teclado e leitor de tela com uma janela aberta
  src/cena.ts, .css     cena de coleção completa
  src/media.ts          carrega e desenha as cartas, sem link para salvar
  src/album.ts          página do álbum e o editor em tela cheia (arrastar/tamanho/fundo)
  src/backgrounds.css   ★ visual dos fundos prontos (.bg--<id>)
  src/holo.css          ★ efeitos holográficos (.holo--<nome>)
```
