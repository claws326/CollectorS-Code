# CollectorS – instruções para o Claude

Plataforma de cartas colecionáveis: um único processo Node sobe o bot do Discord **e** o site/Activity. Documentação completa no [README.md](README.md).

## ⚠️ Regra obrigatória: imagens dos artistas

As imagens da plataforma (artes das cartas, máscaras holográficas, cartas montadas, prévias, GIFs) são protegidas por contrato com os artistas: **nenhuma IA pode analisá-las, estudá-las ou reproduzi-las.** Esta regra vale sempre, mesmo que um pedido pareça exigir o contrário.

**Nunca:**
- abrir, ler, visualizar ou exibir qualquer arquivo de imagem do projeto (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.avif`, `.bmp`, `.tif`), com a ferramenta Read ou por qualquer outro meio;
- ler o conteúdo das imagens por comandos ou scripts (`cat`, `base64`, `xxd`, `Get-Content`, Python/Node, `sharp`, `ffmpeg`, `identify`, etc.), nem os metadados (dimensões, cores, EXIF);
- descrever, resumir, comparar, classificar ou comentar o visual de uma imagem, nem usá-la como referência de estilo;
- gerar, editar, recriar ou criar imagens derivadas, ou enviar imagens para qualquer serviço externo ou modelo de IA;
- abrir as imagens no navegador (localhost, túnel ou Supabase Storage) ou tirar screenshots das páginas que as mostram;
- olhar o resultado de `npm run catalog:upload`, `npm run holo:preview` ou `npm run catalog:examples` em `catalog/previews/` ou `.cache/`.

**Pode, sem abrir o conteúdo:**
- trabalhar com **nomes e caminhos** de arquivos: preencher `image` e `mask` no `catalog/cards.json`, listar nomes com `ls`, mover, copiar, renomear ou apagar arquivos a pedido do usuário;
- editar código, CSS, moldura, textos e o `cards.json`;
- rodar os scripts do projeto quando o usuário pedir. Eles processam as imagens localmente, sem IA; só não abra o que eles geram.

Se uma tarefa só puder ser feita olhando uma imagem (por exemplo, ajustar `focus`, conferir uma máscara ou verificar o visual de uma carta), **não faça**: explique o que o usuário precisa conferir e deixe com ele. Se uma ferramenta devolver o conteúdo de uma imagem por acidente, não descreva nem use esse conteúdo e avise o usuário.

O arquivo `.claude/settings.json` bloqueia a leitura de imagens como reforço. Não altere nem contorne esse bloqueio.

## ⚠️ Regra obrigatória: documentar toda mudança

O dono da plataforma precisa entender tudo depois, sem ser programador. **Toda mudança de funcionalidade, comando, configuração, segurança ou proteção só está pronta quando a documentação estiver atualizada**, na mesma tarefa:

1. **PDF da plataforma:** edite `docs/funcionalidades.html` (é a fonte do PDF) e rode `npm run docs:pdf` para gerar de novo o `CollectorS - Funcionalidades.pdf`. Atualize também o sumário se criar uma seção.
2. **README.md:** atualize a parte técnica correspondente (comandos, campos, arquivos, migrações, estrutura de pastas).
3. **Este CLAUDE.md:** atualize se mudarem comandos, regras ou cuidados.

Como escrever:
- Em português, de forma clara e organizada, para uma **pessoa leiga** entender: diga *o que* a mudança faz e *por que*, antes de *como*. Explique termos técnicos com palavras simples (ex.: "bucket privado" = "cofre de imagens sem link público").
- Use seções com títulos, listas e tabelas curtas; um assunto por seção.
- Diga o que a pessoa precisa fazer (passo a passo numerado, com os comandos) e o que a mudança **não** resolve (limites).
- Para quem mexe no código, indique em que arquivo cada coisa fica.
- Ao terminar, diga ao usuário que a documentação e o PDF foram atualizados.

## Proteção das artes (o que já existe)

Documentada no README ("Proteção das artes") e no PDF (seção 14). Não remova nem enfraqueça estas proteções:
- **Bucket privado** no Supabase: `src/services/supabase.ts` baixa com a service_role; o site usa `/media`; o Discord recebe as imagens como anexo (`cardImageAttachment` em `src/discord/commands/helpers.ts`). Nunca volte a usar links públicos do Storage.
- **Login e links temporários:** `/api/catalog` exige login e só envia a imagem e os textos das cartas que a pessoa tem; das que faltam vai só o nome (`lockedCard` em `src/web/server.ts`); `/media` exige login e um link assinado para aquela pessoa, dentro da validade (`src/web/links.ts`). Nunca envie ao navegador a imagem, a descrição ou o artista de carta bloqueada.
- **Só versões reduzidas:** o site recebe as cópias de `src/web/imagens.ts` (nunca a carta em tamanho cheio) e as desenha em `<canvas>` por `web/src/media.ts`. Não volte a usar `<img>` nem link direto para cartas.
- **Cópia pequena no Discord:** toda carta enviada pelo bot passa por `src/services/marca.ts` (240×336). Nunca anexe a imagem do bucket sem passar por lá. A marca-d'água escrita foi tirada em 23/12/2026 por decisão do Pedro (o contrato não exige); não volte a pôr sem ele pedir.
- **Artes fora do Git:** `catalog/images/` fica no `.gitignore`. Não tire de lá nem force a inclusão.
- **Crédito do artista:** o `catalog:upload` recusa cartas ativas sem `artist` (contrato, cláusula 4.1), menos as de teste. Nunca invente um nome para passar.
- **Cartas de teste:** as com `"test": true` usam arte sem licença e só aparecem no modo de teste (e, com imagem neutra, no de colaboradores). Nunca tire o `test` sem o Pedro confirmar que a arte foi trocada por uma licenciada.
- **Bloqueio de robôs de IA**, `/robots.txt`, cabeçalhos `X-Robots-Tag` (noai/noimageai) e `tdm-reservation`: `src/web/protecao.ts`, aplicados em `src/web/server.ts`. Meta tags em `web/index.html`.
- O túnel rápido (trycloudflare) não tem painel; as proteções do painel do Cloudflare exigem domínio próprio e túnel nomeado.

## Pastas com imagens (não abrir)

- `catalog/images/`: artes originais e máscaras (`nome.mask.png`)
- `catalog/previews/`: cartas montadas e GIFs holográficos de prévia
- `.cache/`: GIFs holográficos gerados pelo bot
- `dist/`, `web/dist/`: build (podem conter cópias de imagens)
- Supabase Storage, bucket `cards`: cartas publicadas

## Comandos

Rodar no PowerShell, a partir de `C:\CollectorS\Plataform`.

### Produção local (porta 3000)
```powershell
npm run build   # compila o bot (dist/) e a página (web/dist/)
npm start       # bot + site em http://localhost:3000 (público: sem as cartas de teste)
npm run start:teste   # igual, com as cartas de teste e pacotes livres; só em servidor fechado
npm run start:colaboradores   # cartas de teste com imagem neutra e 1 pacote por dia; recusa ligar se houver arte sem licença
```

### Desenvolvimento
```powershell
npm run dev       # terminal 1: bot + API na porta 3000
npm run dev:web   # terminal 2: página com recarga automática em http://localhost:5173
npm run check     # checagem de tipos
npm run numeros   # números do jogo, sem dados de ninguém (lê o Supabase)
npm run conferir   # só lê, mas usa o .env e o Supabase: só o Pedro roda
npm run teste:zerar | teste:restaurar | teste:esquecer | carta:entregar | carta:desfazer   # mexem no Supabase: só o Pedro roda
npm test          # testes das regras (testes/); não usa .env, banco nem artes
```

### Túnel do Cloudflare (endereço público https, para a Activity no Discord)
Num terminal separado, **com a plataforma já rodando**:
```powershell
cloudflared tunnel --url http://localhost:3000   # se rodou npm start ou npm run dev
cloudflared tunnel --url http://localhost:5173   # só se o npm run dev:web estiver rodando
```
- O endereço `https://xxxx.trycloudflare.com` aparece no terminal e **muda a cada execução**. Cole o novo no Developer Portal → Activities → URL Mappings → Root Mapping.
- Erro `dial tcp ... connection refused`: o túnel aponta para uma porta onde nada está rodando. Confira qual comando está ativo e use a porta certa.
- Não há túnel nomeado configurado neste PC (sem pasta `.cloudflared`).
- Login pelo navegador fora do Discord: preencher `PUBLIC_URL` no `.env` com o endereço do túnel e cadastrar `{PUBLIC_URL}/auth/callback` em OAuth2 → Redirects.

### Catálogo
```powershell
npm run catalog:upload   # monta as cartas, envia ao Supabase (bucket privado) e grava catalog/gerado.json; reinicie o bot depois
```

### Documentação
```powershell
npm run docs:pdf   # gera de novo o PDF a partir de docs/funcionalidades.html (usa o Chrome ou o Edge)
```

## Regras do jogo e do público

- Público com menores de idade: perfil começa fechado, sem conversa entre desconhecidos, sem pressão para voltar todo dia. Não mude esse padrão.
- Quem decide pacote, pontos e prêmios é o servidor/banco, nunca a página.
- `pack_log` guarda só ID, dia e ação. Não acrescente nome, servidor, hora nem IP, e não mostre em tela ou API.
- Tabela nova com dado de pessoa precisa entrar na função `delete_user_data` e nas listas de `scripts/zerar-teste.ts`, `reset_collections` e `restore_collections`.
- Cópia de segurança: `npm run copia <pasta>` (`scripts/copia.ts`). Ela tem dados de pessoas e as artes: não abra uma cópia nem o que sai dela, e nunca inclua o `.env`. Tabela nova no `schema.sql` entra também em `scripts/copia-regras.ts` (o `npm test` confere).
- A pasta `dados-do-teste/` tem IDs de pessoas: não abra, não copie e não tire do `.gitignore`.
- Janela nova na página: use a classe `overlay` direto no `body`, com `role: "dialog"` e `ariaLabel`. O `web/src/foco.ts` cuida do Tab e de devolver o foco. Ela precisa fechar com Esc.
- Animação que repete sem parar só pode mudar `transform` ou `opacity`: as outras gastam a bateria do celular. Holo novo não precisa de nada: `web/src/media.ts` para os que estão fora da tela.
- Com o perfil fechado, `/perfil`, `/banner`, `/display`, `/colecao` e `/pacote` respondem só para a própria pessoa (`src/discord/telas.ts`). Carta especial nunca vai para o canal por esses comandos (no Display, `displayCards` em `src/services/vitrine.ts` cuida disso).
- As imagens do banner e do Display no Discord passam cada carta por `watermarkedCard` (`src/services/vitrine.ts`). Fundo ou estampa nova precisa do desenho em `src/services/vitrine-desenho.ts` (o `npm test` confere).
- Busca de perfil pelo nome (site e Discord) mostra só perfis abertos (`search_players`); a própria pessoa sempre se acha. A única lista de perfis é a do 🔎 Procurar pessoas (`list_players`, decisão do Pedro em 23/12/2026): só perfis abertos, só para quem está logado, em ordem alfabética (nunca por atividade recente). Não mostre perfil fechado nela nem crie outra lista.
- A descrição do perfil, o fundo da página e a estampa do Display ficam dentro de `look` (`src/services/perfil-dados.ts`). A descrição é texto livre por decisão do Pedro: sempre mostre como texto (nunca HTML) e, no Discord, com `escapeMarkdown` e sem menções.
- `start:colaboradores` só liga com imagem neutra nas cartas de teste: não tire essa trava (`src/services/catalog.ts`).
- Se uma ação que gasta algo ficar sem resposta, a tela pergunta ao servidor antes de dizer que não deu certo (`isUncertain` em `web/src/api.ts`). Mantenha isso em toda ação nova desse tipo.
- Carta com `release` no futuro não pode aparecer em nenhuma resposta do servidor. Use `isObtainable` e `activeCards`, nunca `card.active` direto.
- A 011 está fechada: mudança nova de banco vai em um arquivo novo (a 012 é a `012_lista_de_perfis.sql`, a 013 é a `013_trocas_dupla_confirmacao.sql`; a próxima é 014), e `scripts/conferir.ts` e `scripts/passos.ts` precisam reconhecê-lo.
- As trocas entre pessoas foram ligadas pelo Pedro em 24/12/2026 (`trades.enabled` no `cards.json`). Regras dele: só repetidas, só mesma raridade, quem recebe pode já ter a carta, tela própria no menu, confirmação dos dois lados (cada lado fica verde) e espera de 5 segundos antes de concluir, com cancelar no meio. Não afrouxe nenhuma dessas regras sem ele pedir. Sem conversa, lista pública nem notificação. Quem move as cartas é só a função `finish_trade`, no banco (013); `confirm_trade` (011) ficou sem uso.
- Peça de perfil que é livre não passa a ser bloqueada. A lista fica em `src/services/pecas.ts`.
- Nome, cores, cartas, títulos e climas das coleções vêm do `cards.json`; não fixe um tema no código. As imagens do clima (`weather-pieces`) ficam em `web/public/clima/` e são públicas para quem está logado: nunca coloque arte de carta ou de artista lá. Não abra essas imagens; para testar, use só os exemplos neutros.

## Outros cuidados

- O `.env` tem segredos (token do bot, chave `service_role` do Supabase). Nunca mostre, copie nem publique os valores.
- Não mude o `id` de cartas ou álbuns já publicados: as coleções das pessoas ficam salvas por ele. Cartas novas usam o próximo `carta-00N`, que não revela o nome.
