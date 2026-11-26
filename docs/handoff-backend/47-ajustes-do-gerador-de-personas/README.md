# 47. Ajustes do gerador de personas

12/11/2026. Base: `origin/develop` `fac80615f`. Amostras de 16 personas geradas em hml em 12/11
mostraram defeitos no gerador que valem para qualquer briefing: valores de chip partidos, siglas
em minúscula, campos derivados de um traço só, combinações que se contradizem, voz igual para todos da mesma faixa, classe que não bate com a renda e
um formato de renda que muda a cada geração. Cada documento desta pasta confere um defeito no
código, especifica a correção, os testes e o aceite.

O front dos itens 0 e 1 já está nesta branch (`personas-audit`), na seção Front abaixo. O
backend não foi alterado: os documentos são a especificação.

## Backend

| Doc | Item | Defeito | Correção |
|---|---|---|---|
| `00-infra-cache-e-chunks.md` | 0.1, httpd | o arquivo de build que falta volta como `index.html`, e o `index.html` sai sem `Cache-Control` | `/assets/` sem fallback de SPA e `immutable` só em arquivo com hash (`public/assets` tem 167 arquivos sem hash, 164 deles avatares); `no-cache` no `index.html` |
| `00b-stream-antes-do-persistir.md` | 0, stream | o stream encerra com `concluido` antes de o `persistir` gravar, também por `_terminou` com `pendentes <= 0` | o stream só emite `concluido` depois do `persistido`, com prazo |
| `02-capitalize.md` | 2 | `.capitalize()` põe sigla em minúscula | só a primeira letra; roda na leitura (`atributos_comportamentais_frontend`), então vale para as personas já gravadas |
| `03-decisao-risco-schwartz.md` | 3 | estilo e risco saem de um traço do OCEAN; Schwartz amarrado ao Big Five | a decisão sai de como a persona decide na categoria do briefing (`contexto_produto_servico`), com a evidência como primeira chave do schema; Schwartz sai da narrativa e dos atributos |
| `04-voz.md` | 4 | marcadores de fala e estilo de abstração fixos por faixa, gênero e escolaridade | sorteio no grupo, antes do fan-out, com `random.Random` local; toda chave do corpus com pelo menos dois estilos |
| `05-classe-social-renda.md` | 5 | a classe não cruza com a renda | a renda entra na faixa da classe, sem passar por cima da cota do chip |
| `06-ocupacao-feminino.md` | 6 | a ocupação fica no masculino quando casa com o chip | flexionar também no retorno antecipado, corrigindo o `flexionar_feminino` para texto livre |
| `07-comportamentais-coerentes.md` | 7 | a troca em massa por `tags[i % len]` usa o mesmo índice em todos os atributos (`gerador_personas.py:220-225`) e cria pares contraditórios | casamento tolerante entre chip e chave; troca por lote, sem alinhar índices; resumo das trocas no log |
| `09-consciencia-de-marca.md` | 9 | `nivel_consciencia_marca` sai constante na amostra, decidido persona a persona e sem definição | o campo fica: passa para a Fase 2, com definição, e a etapa de conhecimento copia o valor do perfil |
| `11-renda-investimento-numerico.md` | 11 | o texto da renda sai da LLM sem molde | renda como número e texto por molde; `investimentos` opcional, só quando o briefing fala disso, e a linha do card só aparece com valor |

Itens 5, 6, 9 e 11 também precisam da layer publicada: a geração assíncrona roda na lambda. O
teste de paridade existe para `coerencia_perfil.py` (`test_coerencia_local_ocupacao.py:279`) e
para a Fase 2 (`test_briefing_na_geracao.py`), não para `camada_psicografica.py` nem para os
schemas; o `03` propõe um, que serve também aos itens 4 e 9.

Segmento, marca, canal e outros eixos de um estudo são configuração do grupo: o operador os monta
como chips na tela de atributos, e o gerador já atribui chip customizado por persona
(`_valores_custom`, `gerador_personas.py:893`, gravado em `atributos_demograficos`), mostrado no
card e no resultado da entrevista (`PersonaCoreDataAccordions.tsx:64`; `entrevista_service.py:723`
agrupa as respostas para a tela de resultado). O prompt da entrevista só recebe o chip se ele for
comportamental: a simulação lê só `atributos_comportamentais` (`camada_psicografica.py:1220`,
`:1377`), e um chip demográfico customizado não chega à persona simulada. O rodízio do item 7 vale
também para esses chips.

## Front

Oito commits de front sobre a `fac80615f`, nesta ordem (os dois últimos vêm depois do commit desta nota):

| Commit | O que faz |
|---|---|
| `fix(web): a leitura legada do chip não parte decimal nem continuação` | item 1. No ramo legado do `lerValores` (valor sem ` \| `), a vírgula entre dois dígitos não parte a tag ("R$ 3,5 mil a R$ 7,9 mil") e o pedaço que começa com minúscula se cola à anterior ("Compra pela marca, mas troca se faltar"). Ao editar qualquer chip, o `juntarValores` regrava no formato novo |
| `feat(web): o valor do atributo se edita pelo lápis ou pelo texto` | lápis no hover, check no lugar do X durante a edição; Enter, check e sair do campo salvam; Escape descarta |
| `fix(web): a sugestão de valor usa os atributos que o motor devolve` | as listas usam os ids da ficha demográfica do motor; a comparação ignora percentual, acento e o valor que detalha a sugestão; ocupação, idade, renda e comportamentais ficam sem lista |
| `feat(web): o mock devolve os atributos do grupo de personas` | `POST /personas/gerar-atributos` no `api-mocks.ts`, para ver a tela sem o serviço de personas |
| `fix(web): chunk de build antigo recarrega a página` | item 0. `lib/chunk-reload.ts` ouve o `vite:preloadError` e recarrega no máximo uma vez a cada 10 s; `AppErrorFallback` diz "Saiu uma versão nova da plataforma" quando a recarga já foi gasta |
| `fix(web): a seleção de personas é buscada ao abrir o briefing` | item 0. O chunk da seleção é pedido ao abrir o briefing |
| `fix(web): a vírgula no campo de valor abre um chip novo` | o texto digitado se parte na vírgula fora de decimal e cada pedaço vira uma tag; o campo novo usa o mesmo chip com check da edição |
| `fix(web): a sugestão de classe usa os estratos do motor` | a classe sugere A, B1, B2, C1, C2, D e E, como no schema e no prompt: "Classe B" vira o token `B` no `_classe_tokens`, não casa com o `B1` da persona, e o `_corrigir_classe_social` trocaria a classe de todas pelo chip |

A guarda da recarga é por tempo, e não uma chave limpa quando o app sobe: limpar ao subir entra
em laço quando o chunk que falta é o da própria tela de entrada. O prefetch da seleção é ao abrir
o briefing, e não no início da geração: com o ouvinte global, uma falha no início da geração
recarregaria a página com ela começando.

O `fallback` da `ErrorBoundary` do `@aira/ui` é fixo e não recebe o erro; por isso a causa vem de
`chunkFalhou()`, marcada pelo ouvinte. O design system não foi alterado.

Conferido num build (`NODE_ENV=development vite build`), servido com o mesmo fallback de SPA do
httpd e com o chunk de uma tela apagado com a aba aberta: o console mostrou `Failed to fetch
dynamically imported module`, a página recarregou uma vez e, como o arquivo continuava faltando,
a segunda falha mostrou a mensagem de versão nova, sem laço.

Testes de `src/features/review`, `src/features/users`, `src/lib` e `src/components`: 637 passam (contagem dos seis primeiros commits).
Os 13 vermelhos de `src/lib/api-mocks.test.ts` e os 2 de `ResearchView.test.tsx` ("Baixar e
Enviar por email") já falham na `fac80615f`. `tsc --noEmit` sem erros.

Grupos gravados antes do separador ` | ` ficam no formato legado até a primeira edição. Abrir e
salvar o grupo uma vez regrava os chips no formato novo.

O cabeçalho do httpd (`00-infra-cache-e-chunks.md`) e o front fecham o item 0 juntos: o cabeçalho
evita o `index.html` velho em cache, o front cobre a aba que ficou aberta durante o deploy.
