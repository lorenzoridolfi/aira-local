# Notas de execução (rascunho do relatório; consolidado no RELATORIO.md ao final)

> [!warning] Histórico do motor antigo
> Esta exploração foi feita sobre o motor antigo (`apps/api-ai-squad-old`, corpus em `crew_data/`), antes da v4. Vale pelo raciocínio e pelas medições daquela época, não como descrição do sistema de hoje. Para o estado atual, veja [[arquitetura]], [[alvo-x-hoje]] e [[linha-do-tempo]].

## Estado inicial
- claude-peers fora do ar (Unable to connect) nas duas chamadas; só 1 `claude.exe` na máquina → assumi sessão única e criei `feat/modulos-do-entregavel` a partir de aec247c9.
- Baseline: web 4 falhas (2 SquadSessionCard pré-existentes + 2 timeouts de cache frio que passam quentes); api 70 passed.

## Passo 1 — commit 5d41622e
- 40 módulos no registro; layouts por forma; ReadoutComposto.
- Linhas: Opp 1215→19, Crisis 769→16, Concept 485→40, Ideation 444→15, DeliverableReadout 57→50. readout-modules/ = 3316 linhas (1033 comite, 715 crise, 489 ideacao, 479 sprint, 124 layouts, 86 registro, 76 types, 95 composto, 80 cabecalhos, 37 compartilhados, 102 teste).
- Paridade: 4 fotografias (abas, headings, tabelas, colunas, cards) gravadas ANTES do refactor e iguais DEPOIS.
- Decisões:
  - módulos específicos por forma (ranking-de-ideias/ranking-de-conceitos) porque o contrato difere byte a byte; só verificacao e experts-da-sessao compartilhados.
  - registro keyed pelo slug do módulo (== `componente:` do corpus); layout carrega rótulo das abas.
  - grupos (`ReadoutSectionGroup`) representados como array aninhado no layout.
  - `dispersao-de-conceitos` (sprint) é módulo de segunda leitura, contrato vazio, `secao: "-"`.
  - premissas críticas: contrato pertence a `riscos` (módulo riscos-por-oportunidade), render é do `percurso-do-comite` (mesma AccordionList de antes).
  - crise: FramingBlock antes era incondicional; agora só renderiza com cenário ou membros (caso degenerado: só `processo` preenchido perde o heading "Como o painel enquadrou a questão"). Sem fixture que exercite.
  - `ReadoutComposto` sempre envolve em FontesProvider (ideação/sprint não envolviam; sem fontes o contexto é []), inócuo.
- Regex de combinantes: os literais `\u0300-\u036f` viraram caracteres invisíveis na primeira escrita (o mesmo defeito que o comentário original avisa); corrigido antes do commit.
- DS: as cores literais (`text-emerald-600`, `text-amber-600`, `bg-blue-500`…) são código MOVIDO dos readouts, não novo; o guardrail `ds-only` não acusou nada nos arquivos novos.
- gera_fixture_estudio.py está quebrado contra a N1 (usa grafo.manifests/recipes/recipe_roles); studio-corpus.json está na forma velha (recipe/roles). Não toquei (fora do caminho).

## Passo 2 — commit a61ea6c0
- 40 pastas em `library/visual-artifacts/modulos/<slug>/{modulo.yaml, contrato.json}` + 4 `readout-*.layout.json` + `modulos/_registro-front.json` (exportado por `scripts/dev/exportar-registro-modulos.mjs`, com `fonte_hash`).
- `_exemplo_montado(rel)` em deliverable.py remonta o exemplo na ordem do layout; `_load_context_example` tenta o montado e cai no `.context.json`. Igualdade profunda E de ordem (json.dumps) provada para os 4 templates em `tests/v2/test_v2_exemplo_montado.py` (11 testes). Os 3 templates órfãos (decision-council, structured-debate, synthetic-focus-group) seguem no monolítico.
- Corpus: `ModuloDoc` (extra=forbid; origem Literal metodo|orquestrador|sistema), `parse_modulo(s)`, `CorpusGraph.modulos` + `registro_front`, `_violacoes_de_modulos` (componente ∈ registro; registro ausente com módulos = violação; requer existe e ≠ self). `tests/test_corpus_modulos.py` (15 testes). `test_counts_cobre_as_colecoes` ganhou "modulos".
- Decisões:
  - `.context.json` continua no disco como gêmeo conferido: apagar seria perder o oráculo do teste de igualdade e o fallback dos órfãos. Recomendo apagar os 4 depois de uma sessão real rodar com o montado.
  - `_opcionais` mora no módulo dono do path e é içado para a frente do exemplo montado (a posição no monolítico era a primeira chave).
  - serializer NÃO emite `modulos/` nem `.layout.json`; em `CREW_CORPUS_SOURCE=db` os arquivos chegam pela revisão inteira (`revisions.coletar`) e `loader_db` monta o grafo com `modulos=[]` → a guarda de `componente` não roda no modo banco. Alternativa não tomada: persistir módulos no banco (schema novo; fora do escopo).
  - registro do front exportado por regex, sem runtime TS, para o `--check` rodar em CI só com node. Alternativa: `tsx`/`ts-node` (dependência a mais só para isso).
  - `origem` dos módulos: cabeçalhos, enquadramentos, vereditos, planos, mapa de impactos, percursos = orquestrador; ranking/matriz/critérios/cartões/ideias/crítica/territórios/riscos/dispersão = metodo; verificacao/experts-da-sessao = sistema.
- Vault: entidade `modulo`, `20-chaves/chaves-do-modulo.md`, glossário (linha componente/módulo), alvo-x-hoje (linha ③ + guarda ✅), acervo com `40-acervo/modulos/modulo--<slug>.md` e seção layout nos artefatos. validar-vault exit 0 (222 notas, 0 links quebrados).
- Hooks: PostToolUse só dispara em Write/Edit; escrita via Bash/Python exige rodar gerar-acervo + gerar-canvas + validar à mão. Heredoc com barra invertida quebra neste ambiente (usar Write/Edit).

## Passo 3 — commit f1844da5
- Motor: `MethodDoc.gera`, `SquadDoc.deliverable_modules` (lista; vazia = não declarado, porque `_so_preenchidos` do serializer não distingue `[]` de ausente), `_CHAVES_DO_ENTREGAVEL` (template, modulos — chave a mais em `entregavel:` virou erro), serializer emite `gera:` e `modulos:` só quando preenchidos (árvore canônica byte a byte mantida: os 9 cards foram reescritos PELO serializer).
- Guardas em `_violacoes_da_heranca_de_modulos`: (1) gera → existe, origem metodo, modes em comum; (2) escolha do squad alcançável por elenco+sintetizador → agente → método; (3) fase que nomeia slug de módulo em `blocos_do_entregavel` → está na escolha (se declarada) e algum participante gera no modo da primitiva (`_MODOS_DA_PRIMITIVA`: frame-challenge→opening/inquiry, parallel-inquiry→inquiry, parallel-diverge→divergence, anonymous-peer-review→critique, converge-cluster→synthesis/convergence, converge-decision-matrix→convergence, synthesis→synthesis; primitiva desconhecida não restringe). Tudo mudo quando `modulos=[]` (modo banco).
- `gera:` preenchido: how-might-we [enquadramento]; problem-definition [enquadramento, enquadramento-da-ideacao]; guiding-criteria [criterios-de-priorizacao, criterios-de-avaliacao, criterios-360]; concept-card [cartoes-de-oportunidade, cartoes-de-conceito]; decision-matrix [matriz-de-priorizacao, matriz-de-decisao, matriz-360, ranking-de-ideias, ranking-de-conceitos, dispersao-impacto-esforco, eliminados]; affinity-diagram [territorios]; risk-matrix [riscos-por-oportunidade]; brainstorming [ideias-por-lente]; prototype-testing-plan [plano-de-teste].
- Colisão real: claro › clusterizar tem `blocos_do_entregavel: [territorios, …]` e `territorios` É slug de módulo; a guarda 3 passou porque o sintetizador do claro tem affinity-diagram. Se não tivesse, a ingestão quebraria — a guarda é estrita de propósito.
- Decisões:
  - `deliberacao-por-especialista` (crise) fica `origem: metodo` sem `gera:` em nenhum método. Cada comitê de crise preenche a matriz de impacto com métodos diferentes (steep-pestel / futures-wheel+scenario-planning / risk-matrix+iceberg / …). Alternativas: (a) `gera:` em 6 métodos; (b) reclassificar como orquestrador (a síntese consolida). Recomendo (b) se o orquestrador é quem monta a matriz — o contrato `matriz_impacto` é por especialista, mas nasce na consolidação. Teste `test_todo_modulo_de_metodo_tem_quem_o_gere_menos_o_da_crise` documenta.
  - `ideias-por-lente` ← brainstorming (não está na tabela §4; era a única forma de ele ser alcançável).
  - Nenhum squad real declara `entregavel.modulos`: o layout decide (comportamento anterior); a tela mostra "herdados da forma" e a primeira ação grava a lista inteira. Motivo: declarar nos 4 squads exigiria decidir a crise (acima) e o motor ainda compõe pelo layout.
  - `gera`/`modulos` sem coluna no banco (crew_methods/crew_squad_manifests ainda na forma velha, Estágio 2B pendente).
  - Fixture nova `apps/web/src/mocks/modulos-corpus.json` (gerador próprio, `--check`), em vez de consertar `gera_fixture_estudio.py` (quebrado contra a N1, fora do caminho). `StudioMethod.generates` é preenchido por `loadStudioCorpus` a partir dela.
  - Disponíveis = ∪ gera dos métodos do elenco+sintetizador, mais os módulos orquestrador/sistema do layout da forma (não todos os 21: o cabeçalho da crise num comitê seria ruído).
  - Revisão de composição só confere a escolha DECLARADA (herdada não acusa nada).
  - Node Entregável passou a ser clicável e abre o painel lateral (mesmo modelo da Definição); a fase continua vencendo.
- Front: 420 testes verdes em studio + readout-modules; tsc limpo; guardrail DS 0 achados nos 8 arquivos.
- Motor: 1897 passed; 7 falhas em `test_config_required.py` são WinError 10106 (subprocess/asyncio no Windows), pré-existentes.
- Vault: chaves-do-metodo (gera), chaves-do-squad (entregavel.modulos), chaves-da-fase (blocos com slug), chaves-do-modulo (seção "A chain de herança"), modulo.md, glossário (4 verbos), alvo-x-hoje (③ atualizado + 2 guardas ✅), acervo com "Gera" no método e "gerado por" no módulo. KNOWLEDGE.md do ux-writing: entrada 2026-09-07 componente/módulo.

## Passo 4 — commit (ver git log: "a integridade do entregável vira regra declarada")
- `v2/engine/regras.py` novo (motor genérico; 8 tipos de regra; `Achados` por dente e avisos; `validar_regra` usado pelo parser do corpus em import tardio). Decisão: módulo próprio em vez de crescer `deliverable.py` (4.0k linhas); `deliverable.py` importa e liga.
- `_exemplo_montado` iça `_regras` (somadas dos módulos) para a frente, ao lado de `_opcionais`; o contrato montado SEMPRE tem `_regras` (é a marca "declarado"); sem a chave = legado → `_REGRAS_LEGADAS_MATRIZ/MAPA/AVISOS` (as mesmas regras como dado). `_Montagem.regras`; `_matrix_integrity_defect/_mapa_integrity_defect/_sizing_premissa_avisos` ganharam `regras=`.
- Tabela regra · onde estava · onde está · teste:
  | pesos parcialmente numéricos | `_defeito_dos_pesos` | `todos-ou-nenhum` em criterios-* | test_o_dente_da_matriz_e_o_mesmo… (caso meio) |
  | células/total numéricos, n = critérios, escala 1-5 | `_defeito_da_linha` | `linha-da-matriz` em matriz-* | idem (casos [4,8], "vinte", [5]) |
  | score numérico | laço em `_matrix_integrity_defect` | `numerico` em ranking-*/dispersao | idem (score "alto") |
  | mapa 5-8 | `_mapa_integrity_defect` | `cardinalidade` em mapa-de-impactos | test_o_dente_do_mapa… |
  | enums da grade | idem (`_MAPA_*`) | `enum exige` em mapa-de-impactos | idem |
  | postura no enum | `_defeitos_da_recomendacao_estrategica` | `enum exata` em recomendacao-estrategica | idem |
  | 3-5 ações | idem | `cardinalidade` em recomendacao-estrategica | idem |
  | ação completa | `_acao_incompleta` | `obrigatorios` | idem |
  | premissa fecha | `_avisos_do_conceito` | `premissa-fecha` em cartoes-de-oportunidade (aritmética em `regras.avisos_da_premissa`) | test_o_aviso_do_sizing… |
  | cifra com procedência | (não existia) | `cifra-sem-tag`, aviso | test_cifra_sem_fonte… |
  | vencedora única, paridade conceitos×matriz, autoria da matriz de impacto | `_reconcile_*`, `_ensure_*`, `_matriz_parity_defect` | ficam em Python; `reconcilia:` em 10 módulos + docstring | test_toda_funcao_em_reconcilia_existe… |
- Removidos de deliverable.py: `_defeito_dos_pesos`, `_defeito_da_linha`, `_avisos_do_conceito`, `_produto_da_cadeia`, `_valores_anunciados`, `_numero_ptbr` (agora `regras.numero_ptbr`, reexportado), `_defeitos_da_recomendacao_estrategica`, `_acao_incompleta`, `_CAMPOS_DA_ACAO`, os regex do sizing (movidos). `_MAPA_*`/`_POSTURAS` ficam como fonte das regras legadas e do `_normalize_enums_declarados`.
- Achado colateral: `_PREMISSA_TAG_RE` era definida DUAS vezes em deliverable.py (linha 89 `{0,2000}` sem IGNORECASE, e a do sizing, IGNORECASE `{1,2000}`); a segunda valia em runtime. Agora é uma só, importada de regras.py (a que valia).
- Diferença assumida: a ordem das cláusulas no resumo "matriz de decisão incompleta (a; b; c)" segue a ordem dos módulos no layout (critérios, ranking, matriz), não a do Python (pesos, linhas, ranking). Teste compara cláusulas sem ordem. Alternativa não tomada: ordenar por tipo de regra (quebraria a ordem legada do mapa).
- Fixture de teste: não há `tests/v2/fixtures` de sessões reais; usei as fixtures sintéticas que já pinavam o Python (as de test_v2_deliverable_reconcile) + os exemplos reais dos 4 contratos (parity, não "passa limpo": o exemplo é item-modelo e reprova nos dois caminhos igualmente).
- Suíte: 2016 passed / 66 skipped hermético (os 7 boot_ WinError deselecionados); front 31 testes dos módulos ok após regenerar modulos-corpus.json.

## Passo 5 — commit 7a93c994
- `Derivacao` + `secoes_derivadas` + `derivacao_do_corpus(grafo, squad)` + `_mapa_de_secoes` + `_secoes_ativas` (global fixado por build) em deliverable.py; `SECTION_SOURCES` em v2/config.py; `scripts/medir-secoes.py`; 14 testes.
- Duas correções da derivação depois da primeira medição: só módulos DA FORMA contam (senão `brief`/`riscos`/`territorios` vazavam para formas que não os têm), e os módulos do orquestrador/sistema só entram em fases SEM participante (senão o converge-cluster do sintetizador "escrevia" o título).
- Resultado: derivado ≠ medido em todas as seções dos 7 squads. Recomendação: manter `medido`. Achado forte: `conceitos` do comitê é inalcançável (ninguém tem concept-card).
- Suíte hermética: 2030 passed; web inteira 6 falhas pré-existentes / 3700 passed.
