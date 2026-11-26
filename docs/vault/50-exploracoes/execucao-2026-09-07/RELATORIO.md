---
tipo: relatorio
tags: [exploracao, entregavel, modulo, execucao]
data: 2026-09-07
branch: feat/modulos-do-entregavel (a partir de aec247c9)
---
# Modularização do entregável: relatório da execução de 2026-09-07

> [!warning] Histórico do motor antigo
> Esta exploração foi feita sobre o motor antigo (`apps/api-ai-squad-old`, corpus em `crew_data/`), antes da v4. Vale pelo raciocínio e pelas medições daquela época, não como descrição do sistema de hoje. Para o estado atual, veja [[arquitetura]], [[alvo-x-hoje]] e [[linha-do-tempo]].

> [!abstract] Em uma frase
> Os cinco passos de [[modulos-do-entregavel]] §7.3–7.4 viraram cinco commits em `feat/modulos-do-entregavel`: o front compõe por registro e layout (1), o contrato vive por módulo e o motor recebe o exemplo montado (2), o método declara `gera:` e o squad escolhe `entregavel.modulos` com três guardas no grafo e a autoria no Estúdio (3), a integridade é `_regras` declaradas no módulo (4), e o mapa seção → fase ganhou um irmão derivado, só medido (5). Nenhum default de sessão mudou; nenhuma regressão de teste.

Contexto de execução: `claude-peers` fora do ar nas duas chamadas (início e fim), então `set_summary` não foi publicado; só um `claude.exe` na máquina, assumi sessão única e criei a branch. Nenhum dos arquivos da outra sessão (`CLAUDE.md`, `App.tsx`, `LoginForm.tsx`, `AuthProvider.tsx`, `.obsidian/graph.json`) foi tocado. Nada foi enviado ao remoto.

## Os commits

| Passo | Commit | Assunto |
|---|---|---|
| 1 · front | `5d41622e` | os quatro readouts viram layouts sobre um registro de módulos |
| 2 · corpus + motor | `a61ea6c0` | o contrato do entregável passa a viver por módulo |
| 3 · autoria | `f1844da5` | o método diz o que gera e o squad escolhe o que mostra |
| 4 · integridade | `f832a1d8` | a integridade do entregável vira regra declarada |
| 5 · medição | `7a93c994` | o mapa seção→fase ganha um irmão derivado, só de medição |
| fecho | (este) | relatório, estado da exploração, notas |

## Passo 1 — o front compõe por registro e layout

**Feito.** `apps/web/src/features/aira-squad/readout-modules/`: `types.ts` (`Modulo`, `Entrada`, `Layout`), `registro.ts` (`MODULOS`, 40 chaves), `layouts.ts` (4 layouts), `ReadoutComposto.tsx`, os módulos por forma (`comite.tsx`, `crise.tsx`, `ideacao.tsx`, `sprint.tsx`, `cabecalhos.tsx`, `compartilhados.tsx`). Os quatro `*Readout.tsx` viraram uma linha cada sobre `ReadoutComposto`.

| Arquivo | Antes | Depois |
|---|---|---|
| OpportunityCommitteeReadout.tsx | 1.215 | 19 |
| CrisisCommitteeReadout.tsx | 769 | 16 |
| ConceptIdeationReadout.tsx | 485 | 40 |
| IdeationReadout.tsx | 444 | 15 |
| DeliverableReadout.tsx | 57 | 50 |
| readout-modules/ (novo) | 0 | 3.316 (1.033 comitê · 715 crise · 489 ideação · 479 sprint · o resto infra e teste) |

Paridade provada, não prometida: `paridade.test.tsx` fotografou a estrutura de cada forma (abas, títulos, tabelas, colunas, cards expansíveis) ANTES do refactor em `__fixtures__/estrutura-*.json` e as quatro fotografias batem DEPOIS.

**Decisões assumidas**
- Módulos específicos por forma (`ranking-de-ideias` e `ranking-de-conceitos`, não um `ranking`): o bloco React se repete, o contrato não — o hint de `titulo`, o exemplo do ranking e os critérios diferem byte a byte em cada `.context.json`, e é o contrato que vai ao prompt. Só `verificacao` e `experts-da-sessao` (sistema, contrato vazio) são compartilhados. Alternativa: um módulo por bloco com contrato parametrizado; recusada porque a paridade byte a byte do passo 2 não fecharia.
- `dispersao-de-conceitos` é segunda leitura da matriz 360 (contrato vazio, `secao: "-"`).
- As premissas críticas do comitê: contrato em `riscos-por-oportunidade`, render em `percurso-do-comite` (a mesma `AccordionList`).
- A crise: `FramingBlock` era incondicional, agora só com cenário ou membros. Caso degenerado (só `processo` preenchido) perde o heading "Como o painel enquadrou a questão"; nenhuma fixture o exercita.
- Cores literais (`text-emerald-600` etc.) nos módulos são código MOVIDO dos readouts; o guardrail `ds-only` não acusou nada nos arquivos novos.

**Ficou de fora:** `gera_fixture_estudio.py` está quebrado contra a N1 (`grafo.manifests`); não toquei.

## Passo 2 — o contrato vive por módulo; o motor recebe o exemplo montado

**Feito.** `crew_data/library/visual-artifacts/modulos/<slug>/{modulo.yaml, contrato.json}` (40 pastas), `readout-<forma>.layout.json` ao lado de cada template em uso (4), `modulos/_registro-front.json` exportado do front por `scripts/dev/exportar-registro-modulos.mjs` (com `fonte_hash` e `--check`). No motor: `_exemplo_montado(rel)` em `deliverable.py` remonta o exemplo na ordem do layout e `_load_context_example` o prefere ao `.context.json`. No corpus: `ModuloDoc`, `parse_modulo(s)`, `CorpusGraph.modulos` + `registro_front`, `_violacoes_de_modulos` (componente ∈ registro do front; `requer` existe e ≠ self).

| Prova | Onde |
|---|---|
| exemplo montado == `.context.json`, profundo E em ordem (`json.dumps`), nas 4 formas | `tests/v2/test_v2_exemplo_montado.py` |
| corpus real: 40 módulos, origem no vocabulário, `componente == slug`, contratos vazios = {dispersao-de-conceitos, experts-da-sessao, verificacao} | `tests/test_corpus_modulos.py` |
| registro do front em dia (hash das fontes) e `--check` | idem |

**Decisões assumidas**
- O `.context.json` continua no disco como gêmeo conferido: é o oráculo do teste de igualdade e o fallback dos 3 templates órfãos (decision-council, structured-debate, synthetic-focus-group). Recomendo apagar os 4 gêmeos depois de uma sessão real rodar com o montado.
- `_opcionais` mora no módulo dono do path e é içado para a frente do exemplo (a posição que tinha no monolítico).
- O serializer NÃO emite `modulos/` nem `.layout.json`; em `CREW_CORPUS_SOURCE=db` os arquivos chegam pela revisão inteira (`revisions.coletar`) e `loader_db` monta o grafo com `modulos=[]` — a guarda de `componente` não roda no modo banco. Alternativa não tomada: persistir módulos no banco (schema novo, fora do escopo).
- Registro do front exportado por regex, sem runtime TypeScript, para o `--check` rodar em CI só com node.
- `origem` dos 40: cabeçalhos, enquadramentos, vereditos, planos, mapa de impactos e recomendação estratégica = `orquestrador`; ranking, matriz, critérios, cartões, ideias, crítica, territórios, riscos, dispersão, enquadramento do comitê, plano de teste e deliberação = `metodo`; verificação, experts, percursos, decisão da ideação, crítica por pares = `sistema`.

## Passo 3 — o método gera, o elenco traz, o squad escolhe, a fase alimenta

**Feito.** Motor: `MethodDoc.gera`, `SquadDoc.deliverable_modules` (`entregavel.modulos`), `_CHAVES_DO_ENTREGAVEL` (chave a mais em `entregavel:` virou erro de parse), serializer emite `gera:` e `modulos:` só quando preenchidos (a árvore canônica byte a byte se manteve: os 9 cards foram reescritos PELO serializer). `graph.py::_violacoes_da_heranca_de_modulos`, três guardas, acumulando: (1) `gera:` → existe, `origem: metodo`, `modes` em comum; (2) módulo escolhido de método é alcançável por elenco + sintetizador → agente → método; (3) fase cujo `blocos_do_entregavel` nomeia slug de módulo → está na escolha (quando declarada) e algum participante o gera no modo da primitiva (`_MODOS_DA_PRIMITIVA`). Tudo mudo com `modulos=[]` (modo banco).

`gera:` preenchido em 9 cards (a tabela §4): how-might-we [enquadramento] · problem-definition [enquadramento, enquadramento-da-ideacao] · guiding-criteria [criterios-de-priorizacao, criterios-de-avaliacao, criterios-360] · concept-card [cartoes-de-oportunidade, cartoes-de-conceito] · decision-matrix [matriz-de-priorizacao, matriz-de-decisao, matriz-360, ranking-de-ideias, ranking-de-conceitos, dispersao-impacto-esforco, eliminados] · affinity-diagram [territorios] · risk-matrix [riscos-por-oportunidade] · brainstorming [ideias-por-lente] · prototype-testing-plan [plano-de-teste].

Front (Estúdio): `studio/lib/modulos.ts` (disponíveis × escolhidos × quem alimenta, espelho das guardas), `modulos/ModuloPreview.tsx` (o bloco REAL do registro sobre o exemplo do contrato + `requer`), `modulos/ComponentesDoMetodo.tsx` + aba **Componentes · N** em `MethodDetailPanel` (`/canvas/library/methods/:slug`, só quando o card declara), `DeliverableSection.tsx` reescrita (Escolhidos / Disponíveis agrupados por quem traz, com Escolher/Tirar e preview) aberta pelo clique no node **Entregável** do compor, `studio-validate.ts` (erro: ninguém do elenco traz; recomendação: nenhuma fase alimenta), `corpus-files.ts`/`yaml-phase-doc.ts` (round-trip de `deliverable_modules` no Code). Fixture nova `apps/web/src/mocks/modulos-corpus.json` gerada por `apps/api-ai-squad/scripts/gera_fixture_modulos.py` (com `--check`); `StudioMethod.generates` e `StudioSquad.deliverableModules`. Entrada 2026-09-07 no `KNOWLEDGE.md` do `aira-ux-writing`: falado **componente**, vault e código **módulo**, e os quatro verbos.

Achado real da guarda 3: `squad-inteligencia-estrategica-claro › clusterizar` declara `blocos_do_entregavel: [territorios, …]` e `territorios` É slug de módulo; passou porque o sintetizador tem `affinity-diagram`. Se não tivesse, a ingestão quebraria — a guarda é estrita de propósito.

**Decisões assumidas (as que mudam produto estão em "Decisões pendentes")**
- Nenhum squad real declara `entregavel.modulos`: sem declaração o layout da forma decide, como antes; a tela mostra "herdados da forma" e a primeira ação grava a lista inteira no squad, para "tirar um" nunca virar "tirar todos".
- Disponíveis = ∪ `gera:` dos métodos do elenco + sintetizador, mais os módulos do orquestrador e do sistema DO LAYOUT DA FORMA (não os 21 de todas as formas: o cabeçalho da crise num comitê seria ruído).
- A revisão de composição só confere a escolha declarada (herdada não acusa nada).
- `gera:` e `modulos:` sem coluna no banco (`crew_methods`/`crew_squad_manifests` ainda na forma velha; Estágio 2B pendente). Git é a forma canônica, como os módulos.
- `ideias-por-lente` ← brainstorming não está na tabela §4; entrou porque era o único jeito de o módulo ser alcançável.

## Passo 4 — a integridade vira regra declarada no módulo

**Feito.** `v2/engine/regras.py` novo: motor genérico de regras (8 tipos: `todos-ou-nenhum`, `linha-da-matriz`, `numerico`, `cardinalidade`, `enum`, `obrigatorios`, `premissa-fecha`, `cifra-sem-tag`), `Achados` por `dente` (matriz, mapa) e avisos, `validar_regra` que o parser do corpus usa (import tardio) para recusar regra que o motor não entende. `_exemplo_montado` iça `_regras` (somadas dos módulos) para a frente do exemplo; `_Montagem.regras`; `_matrix_integrity_defect`, `_mapa_integrity_defect` e `_sizing_premissa_avisos` aplicam as regras do contrato — ou, no template monolítico (sem layout), as `_REGRAS_LEGADAS_*`, que são as mesmas regras como dado. `reconcilia:` em 10 `modulo.yaml` nomeia o que ficou em Python por ser junção entre seções, e a docstring de cada função devolve o nome do módulo.

| Regra | Estava em | Está em | Teste que prova a igualdade |
|---|---|---|---|
| pesos parcialmente numéricos | `_defeito_dos_pesos` | `todos-ou-nenhum` em criterios-de-priorizacao / -de-avaliacao / -360 | `test_o_dente_da_matriz_e_o_mesmo…` (caso meio) |
| células e total numéricos, n = critérios, escala 1-5 | `_defeito_da_linha` | `linha-da-matriz` em matriz-de-priorizacao / -de-decisao / -360 | idem ([4,8], "vinte", [5]) |
| score numérico do ranking | laço em `_matrix_integrity_defect` | `numerico` em ranking-de-ideias / -de-conceitos / dispersao-impacto-esforco | idem ("alto") |
| mapa com 5 a 8 impactos | `_mapa_integrity_defect` | `cardinalidade` em mapa-de-impactos | `test_o_dente_do_mapa_e_o_mesmo…` |
| horizonte/severidade/probabilidade nos enums | idem (`_MAPA_*`) | `enum exige` em mapa-de-impactos | idem |
| postura no enum | `_defeitos_da_recomendacao_estrategica` | `enum exata` em recomendacao-estrategica | idem |
| 3 a 5 ações | idem | `cardinalidade` em recomendacao-estrategica | idem |
| ação completa | `_acao_incompleta` | `obrigatorios` em recomendacao-estrategica | idem |
| a premissa do sizing fecha (aviso) | `_avisos_do_conceito` | `premissa-fecha` em cartoes-de-oportunidade (aritmética em `regras.avisos_da_premissa`) | `test_o_aviso_do_sizing_e_o_mesmo…` |
| toda cifra com `[fonte:]` ou `[premissa:]` (aviso) | não existia | `cifra-sem-tag` em cartoes-de-oportunidade | `test_cifra_sem_fonte…` |
| vencedora única · paridade conceitos × matriz · autoria da matriz de impacto | `_reconcile_*`, `_ensure_*`, `_matriz_parity_defect` | ficam em Python; `reconcilia:` + docstring | `test_toda_funcao_em_reconcilia_existe…` |

Removidos de `deliverable.py`: `_defeito_dos_pesos`, `_defeito_da_linha`, `_avisos_do_conceito`, `_produto_da_cadeia`, `_valores_anunciados`, `_numero_ptbr` (agora `regras.numero_ptbr`, reexportado), `_defeitos_da_recomendacao_estrategica`, `_acao_incompleta`, `_CAMPOS_DA_ACAO` e os regex do sizing. `_MAPA_*`/`_POSTURAS` ficam como fonte das regras legadas e do `_normalize_enums_declarados`.

Achado colateral: `_PREMISSA_TAG_RE` era definida DUAS vezes em `deliverable.py` (linha 89, `{0,2000}` sem IGNORECASE; e a do sizing, IGNORECASE `{1,2000}`); a segunda valia em runtime e é a que ficou, importada de `regras.py`.

**Decisões assumidas**
- Motor de regras em módulo próprio (`regras.py`) em vez de crescer `deliverable.py`; `deliverable.py` importa e liga. Ainda assim `deliverable.py` foi de 4.048 para 4.187 linhas: saíram ~150 de Python de regra, entraram as regras legadas como dado (~60) e o passo 5 (~130).
- Regras nos módulos por path, e as legadas em código para os 3 órfãos, em vez de `_regras` no `.context.json` deles: dois gêmeos (crise, sprint) são formatados à mão e não sobrevivem a um `json.dumps`.
- A ordem das cláusulas no resumo "matriz de decisão incompleta (a; b; c)" passa a ser a dos módulos no layout (critérios, ranking, matriz), não a do Python (pesos, linhas, ranking); os testes comparam cláusulas sem ordem. Alternativa (ordenar por tipo de regra) quebraria a ordem legada do mapa da crise.
- Não há `tests/v2/fixtures` de sessões reais; a paridade foi provada sobre as fixtures sintéticas que já pinavam o Python (`test_v2_deliverable_reconcile.py`) e sobre os exemplos reais dos 4 contratos (paridade, não "passa limpo": o exemplo é item-modelo e reprova nos dois caminhos igualmente).
- `_normalize_enums_declarados` segue lendo o hint do exemplo (que já é declarativo), não a regra `enum`.

## Passo 5 — o mapa seção → fase derivado, só medido

**Feito.** `secoes_derivadas(phases, Derivacao)` e `derivacao_do_corpus(grafo, squad)` em `deliverable.py`; `CREW_SECTION_SOURCES=medido|declarado|derivado` (`v2/config.SECTION_SOURCES`, default `medido`, valor desconhecido cai em `medido`); `_mapa_de_secoes(squad)` fixa o mapa ativo uma vez por `build_deliverable` e `_focused_prior` o lê nos cinco pontos; `apps/api-ai-squad/scripts/medir-secoes.py` imprime os três mapas por squad (saída integral em `medir-secoes.txt` ao lado deste relatório). O script roda no ambiente hermético da suíte (importa `conftest`) porque a config do motor busca o secret da plataforma no import.

Regra da derivação: a seção S vem da fase F quando algum participante de F tem método que `gera:` um módulo DA FORMA (do layout) cujo contrato possui S, num modo que a primitiva de F serve; os módulos do orquestrador e do sistema entram pelas fases SEM participante (triagem, síntese) no modo da primitiva — um `converge-cluster` do sintetizador não escreve o veredito.

**Recomendação: NÃO trocar o default.** `derivado == medido` em nenhuma seção de nenhum dos 7 squads. A régua do prompt era trocar só se coincidisse. Onde e por que divergem (comitê de oportunidades como exemplo; a tabela inteira está em `medir-secoes.txt`):

| Seção | medido | derivado | Por quê |
|---|---|---|---|
| `titulo`, `contexto_uma_linha` | frame-challenge, synthesis | synthesis | O medido diz o que o modelo precisa LER (104 de 104 sessões escreviam o título sem ver a síntese, e a triagem enquadra); o derivado diz quem ESCREVE (o cabeçalho é do orquestrador, `modes: [synthesis]`). Dar `modes: [opening, synthesis]` aos cabeçalhos aproximaria os dois |
| `conceitos` | 5 primitivas | **—** | Ninguém do elenco do comitê tem `concept-card`: `cartoes-de-oportunidade` é INALCANÇÁVEL. Hoje os cards nascem no refinamento (parallel-inquiry) e na síntese. Decisão pendente abaixo |
| `decisao` | parallel-diverge, converge-cluster, converge-decision-matrix | parallel-inquiry, converge-decision-matrix | `guiding-criteria` serve inquiry/opening e gera os critérios (seção `decisao`) nas fases de leitura; o medido inclui divergência e clustering porque a matriz precisa ler os nomes das ideias, não porque alguém escreva `decisao` ali |
| `riscos` | parallel-inquiry, anonymous-peer-review, converge-decision-matrix | converge-decision-matrix | Só o avaliador-crítico tem `risk-matrix`, e ele participa da priorização; o refinamento e a crítica alimentam riscos na prosa sem método declarado |
| `bastidores` | — (lê tudo, de propósito) | synthesis | O percurso é módulo do sistema (`modes: [synthesis]`); o medido deixa `bastidores` sem foco por medição de n-gramas |
| `matriz_impacto` (crise) | — | — | `deliberacao-por-especialista` não tem `gera:` (decisão pendente) |
| `brief` | frame-challenge, parallel-inquiry | parallel-inquiry | `how-might-we`/`problem-definition` são do pesquisador, que não está na triagem (fase sem participante) |

O que a medição diz de estrutural: o mapa medido responde "o que o modelo precisa ler para escrever S"; o derivado responde "quem tem método para escrever S". São perguntas diferentes, e a segunda é a certa para AUTORIA (é a chain do passo 3), não para FOCO DE PROMPT. Se um dia o motor preencher o módulo NA FASE em que o método roda (§3.3 da exploração), o derivado deixa de ser mapa de foco e vira o próprio plano de preenchimento — aí a pergunta do medido some. Até lá, `medido`.

## Decisões pendentes (produto), com recomendação

1. **`deliberacao-por-especialista` (crise) não tem método que o gere.** Cada comitê de crise preenche a matriz de impacto com métodos diferentes (steep-pestel / futures-wheel + scenario-planning / risk-matrix + iceberg / …). Opções: (a) `gera:` em 6 métodos; (b) reclassificar como `origem: orquestrador` (a síntese consolida a matriz, uma linha por especialista). **Recomendo (b)**: o contrato é por especialista, mas nasce na consolidação, e `_matriz_parity_defect` já é reconciliação do orquestrador.
2. **`cartoes-de-oportunidade` é inalcançável pelo elenco do comitê** (ninguém tem `concept-card`). Opções: (a) dar `concept-card` ao especialista de setor e ao pesquisador de design (quem refina); (b) `origem: orquestrador`. **Recomendo (a)**: os cards têm lente, sizing e próximo passo escritos por quem refina; é repertório que falta, não síntese. Hoje passa porque nenhum squad declara `entregavel.modulos`; no dia em que o comitê declarar, a guarda 2 acusa.
3. **Declarar `entregavel.modulos` nos 4 squads em uso?** Não declarei: exigiria decidir 1 e 2 antes, e o motor ainda compõe pelo layout. Declarar é uma linha por squad depois das duas decisões.
4. **Apagar os 4 `.context.json` gêmeos** depois de uma sessão real com o montado (o teste de igualdade passa a comparar contra o commit anterior, ou some).

## Testes — baseline × final

| Suíte | Baseline (aec247c9) | Final (7a93c994) | Regressão |
|---|---|---|---|
| web · `src/features/aira-squad` | 4 falhas / 1.250 passed (2 SquadSessionCard pré-existentes + 2 timeouts de cache frio) | — (rodei a suíte inteira, abaixo) | — |
| web · suíte inteira | (não rodada no baseline) | 6 falhas / 3.700 passed em 310 arquivos | **nenhuma**: 2 SquadSessionCard (baseline) + 4 personas SSE (`.env.local` :3010, memória `vermelhos-pre-existentes-suite-web`) |
| web · studio + readout-modules | — | 420 passed (38 arquivos) no passo 3; 31 dos módulos verdes após o passo 4 | — |
| api · `tests/v2 -k "readout or deliverable or structured"` | 70 passed | 223 passed (com `regras`, `secoes`, `montado`) | nenhuma |
| api · hermético inteiro (`-k "not pg_ and not promote_squad and not boot_"`) | — | 2.030 passed / 66 skipped | os 7 `boot_*` de `test_config_required.py` são WinError 10106 (asyncio/subprocess no Windows), pré-existentes; `test_config_corpus_source.py` idem; `-m pg` precisa de Docker |
| tsc (`apps/web`) | — | limpo | — |
| guardrail DS (`ds-only`) | — | 0 achados nos 8 arquivos do front do passo 3 | — |
| `validar-vault.py` | exit 0 | exit 0 (222 notas, 0 links quebrados, acervo em dia) em cada commit | — |

Testes novos: `paridade.test.tsx` (4), `test_v2_exemplo_montado.py` (11), `test_corpus_modulos.py` (15), `test_corpus_heranca_de_modulos.py` (18), `modulos.test.ts` (13), `studio-validate.test.ts` (+6), `corpus-files.test.ts` (+2), `MethodDetailPanel.test.tsx` (+2), `DeliverableSection.test.tsx` (5), `test_v2_regras_declaradas.py` (126), `test_v2_secoes_derivadas.py` (14).

## Números antes → depois

| Medida | Antes | Depois |
|---|---|---|
| linhas dos 5 readouts do front | 2.970 | 140 (+ 3.316 em `readout-modules/`, dos quais 102 de teste) |
| lugares onde a forma do entregável é decidida no front | 4 componentes | 1 registro + 4 layouts (dados) |
| contrato do entregável | 7 `.context.json` monolíticos | 40 `contrato.json` por módulo + 4 layouts (+ 3 monolíticos órfãos, + 4 gêmeos conferidos) |
| métodos com `gera:` | 0 de 43 (`visual-artifact: none`) | 9 |
| guardas do grafo sobre módulos | 0 | 5 (componente, requer, gera, escolha alcançável, fase alimenta) |
| regras de integridade em Python | 5 funções para 1 forma cada | 8 tipos de regra, 19 declarações em 12 módulos, 1 motor |
| `deliverable.py` | 4.048 linhas | 4.187 (+ `regras.py` 380) |
| diff total da branch | — | 349 arquivos, +22.307 / −13.187 (acervo do vault regenerado incluso) |

## Checklist de revisão para o Franklin

1. As três decisões pendentes acima (crise, cartões do comitê, declarar `entregavel.modulos`).
2. `DeliverableSection`: o gesto "primeira ação grava a lista inteira" está certo? (alternativa: começar vazio e obrigar a escolher).
3. A aba **Componentes** do método: o preview usa o bloco REAL sobre o item-modelo do contrato — conferir se o item-modelo desenha bem em `PriorityMatrix`/`ScatterMatrix` (uma linha só).
4. Vocabulário: "componente" em tela, "módulo" no resto — entrada no `KNOWLEDGE.md`; `Trazidos por <agente>`, `Da síntese e do sistema`, `herdados da forma`.
5. A ordem das cláusulas do defeito da matriz mudou (módulos no layout, não Python): aceitável?
6. Regra nova `cifra-sem-tag` como AVISO: promover a dente pede A/B (a mesma régua do P28).
7. `reconcilia:` como rastreabilidade sem execução: suficiente, ou a guarda deve viver no grafo (importaria o motor no corpus)?
8. Os 4 `.context.json` gêmeos: apagar quando?
9. `medir-secoes.py` importa `conftest` para rodar fora do pytest: aceitável como ferramenta de medição, ou vale um `config` sem secret para scripts?
10. O `deliverable.py` cresceu 139 linhas apesar de perder as regras: o passo 5 pode ir para `secoes.py` se preferir.

## Adendo da tarde: as decisões pendentes fecharam pela régua de origem

Na conversa depois do relatório o Franklin fixou o critério: **procedimento nomeado é do elenco; julgamento sobre o conjunto é do orquestrador; e o que a mecânica da fase ou do motor produz é do sistema.** A régua está escrita uma vez, em [[modulo]], e foi aplicada ao corpus em cinco mudanças, num commit próprio.

| Mudança | O quê | Prova |
|---|---|---|
| 1 · régua | seção "Quem produz o quê" na entidade módulo; linha `origem` das chaves; as quatro linhas que diziam "pendente" | `validar-vault.py` exit 0 |
| 2 · reclassificação | `deliberacao-por-especialista` → `sistema` (não `orquestrador`, como o relatório dizia, nem `metodo` com `gera:` em mais de trinta métodos: é a primitiva `parallel-inquiry` que a produz, uma linha por participante, a forma da crítica por pares); `decisao-da-ideacao` → `orquestrador` | `test_todo_modulo_de_metodo_tem_quem_o_gere` sem exceção |
| 3 · repertório | `concept-card` no repertório dos quatro que refinam no comitê (especialista de setor, pesquisador de design, analista de mercado, parcerias), com propósito por lente; o método passa a servir `inquiry` (card e índice), porque o refinamento é `parallel-inquiry` e sem isso a guarda da fase reprovaria no dia em que as fases nomearem módulos | `test_parse_agent_*` (109 bindings), guarda 1 do grafo, derivação de `conceitos` = refinamento + priorização |
| 4 · escolha explícita | os 7 squads declaram `entregavel.modulos` com a lista do `layout.json` da sua forma; a guarda 2 passou em todos na primeira tentativa | `test_todo_squad_real_declara_a_lista_do_seu_layout` |
| 5 · teste | a exceção da crise saiu do teste; contagens pinadas atualizadas (105 → 109 bindings) | suíte hermética do motor: 2.031 passed |

Um ajuste de motor veio junto, porque a régua muda o que "derivado" significa para o sistema: em `secoes_derivadas`, módulo `sistema` com `modes` passa a nascer nas fases COM participante cuja primitiva serve o modo (é o que a primitiva produz), enquanto o orquestrador segue nas fases sem participante. Com isso `matriz_impacto` da crise deriva da deliberação, igual ao declarado, e `conceitos` do comitê deixa de ser vazio. `medir-secoes.txt` foi regenerado; a recomendação de manter `medido` não muda.

Origem dos 40 módulos agora: 18 de método, 14 do orquestrador, 8 do sistema. Nenhum módulo de método sem gerador; nenhum squad sem escolha declarada.

Cuidado registrado no caminho: `pathlib.write_text` no Windows grava CRLF, e os arquivos do corpus são LF; o teste da árvore canônica pegou os seis arquivos e o `sed` os devolveu. Escrita no corpus por Python pede `newline="\n"` ou a passagem pelo serializer.
