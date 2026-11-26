---
tipo: prompt
tags: [exploracao, execucao, entregavel]
data: 2026-09-07
para: colar numa sessão nova do Claude Code nesta worktree; execução sem supervisão
---
# Prompt — execução inline dos módulos do entregável

> [!warning] Histórico do motor antigo
> Esta exploração foi feita sobre o motor antigo (`apps/api-ai-squad-old`, corpus em `crew_data/`), antes da v4. Vale pelo raciocínio e pelas medições daquela época, não como descrição do sistema de hoje. Para o estado atual, veja [[arquitetura]], [[alvo-x-hoje]] e [[linha-do-tempo]].

> Cole tudo abaixo da linha numa sessão nova. Não é para responder; é para executar.

---

Execute, sem parar para perguntar, os cinco passos de **modularização do entregável** descritos em `D:\Git\_worktrees\aira-plataform\crew-data-rebase\.tasks\obsidian-vault\50-exploracoes\modulos-do-entregavel.md` §7.3–7.4. Eu não estarei presente; avalio o resultado amanhã pelo relatório que você deixar. Trabalhe como um colega sênior trabalharia sozinho à noite: decisões rotineiras são suas, decisões que mudam o produto ficam registradas como "assumi X porque Y" no relatório e o trabalho segue.

## Antes de escrever qualquer linha

1. Leia, nesta ordem, e não pule: `CLAUDE.md` da raiz; `.tasks/obsidian-vault/README.md`; `50-exploracoes/modulos-do-entregavel.md` inteiro; `00-arquitetura/glossario.md`; `10-entidades/entregavel.md`; `20-chaves/chaves-da-fase.md` (a seção Saída); `30-chains/04-injecao.md`.
2. Leia o código que vai tocar, inteiro, antes de tocar: `apps/api-ai-squad/src/v2/engine/deliverable.py` (4.048 linhas — sim, inteiro; as decisões estão nos comentários), `apps/web/src/features/aira-squad/lib/readout.ts`, `components/DeliverableReadout.tsx`, os quatro `components/*Readout.tsx`, `components/readout-blocks.tsx`, `components/readout-viz.tsx`, `apps/api-ai-squad/src/corpus/graph.py`, `entities.py`, `parser.py` (o `parse_method`), `squad_parser.py`.
3. Vocabulário: o do glossário. Squad, processo, fase, assento, especialista, **orquestrador** (não "facilitador" — foi renomeado em 06/09), entregável, módulo, contrato, acervo. Em string visível ao usuário, invoque a skill `aira-ux-writing` e leia o `KNOWLEDGE.md` dela antes de escrever — "Componentes", "Disponíveis", "Escolhidos" e qualquer rótulo novo passam por ela. Nunca cor literal em `className`/`style`: tokens do `@aira/ui`; o hook bloqueia.
4. Estado da árvore e das sessões: rode `git status --short` e `list_peers` (claude-peers, scope `directory`). Se houver outra sessão ativa nesta worktree, **não troque de branch** — trabalhe em `squad-mjv-adm` com commits por pathspec. Se não houver, crie `feat/modulos-do-entregavel` a partir do HEAD e trabalhe nela. Nunca toque em `CLAUDE.md`, `apps/web/src/App.tsx`, `LoginForm.tsx`, `AuthProvider.tsx` nem em qualquer arquivo que já esteja modificado por outra sessão.
5. Baseline de testes ANTES de qualquer mudança, gravada em arquivo: `pnpm --filter web test -- --run src/features/aira-squad` (vitest; roda no Node atual, não instale outro) e `cd apps/api-ai-squad && PYTHONPATH=src .venv/Scripts/python.exe -m pytest tests/v2 -x --continue-on-collection-errors -q -k "readout or deliverable or structured"`. A suíte tem vermelhos pré-existentes (memória do projeto: 15 só-Windows no api-ai-squad; 6 no web por `.env.local`); **só falha nova conta como regressão**. Salve a lista de falhas do baseline em `.tasks/obsidian-vault/50-exploracoes/execucao-2026-09-07/baseline-testes.txt`.

## Regras de execução

- **Um commit por passo**, mensagem na convenção do `CLAUDE.md` (assunto narra o que o sistema passa a fazer; corpo com o porquê e a evidência — linhas antes/depois, teste que passou; "Fora deste commit, de propósito" quando sobrar coisa). `git add` sempre com pathspec; `git diff --cached --name-only` antes de commitar; nenhuma marca de LLM. O antivírus dá `Permission denied` intermitente em `.git/objects`: repita o comando em loop até 25 vezes com 1 s de intervalo; ele converge.
- **Nunca push.** Nunca `reset --hard`, nunca `stash` sem tag, nunca `add -A`.
- O hook `aira-arquitetura-guard.mjs` vai disparar em cada escrita no motor e no corpus: leia o que ele apontar, e depois de cada passo atualize a camada conceitual do vault que ele não regenera — `10-entidades/entregavel.md`, `20-chaves/chaves-da-fase.md`, `20-chaves/chaves-do-metodo.md`, `20-chaves/chaves-do-squad.md`, `00-arquitetura/glossario.md` (a entidade **módulo**), `00-arquitetura/alvo-x-hoje.md`. `python .tasks/obsidian-vault/_scripts/validar-vault.py` tem de sair 0 antes de cada commit; o vault entra no mesmo commit do passo.
- Se um passo travar por algo que só eu posso decidir, **não pare**: registre o bloqueio no relatório com as opções e a sua recomendação, deixe o passo no estado mais seguro (código atrás de flag, default = comportamento atual), e siga para o próximo passo que não dependa dele.
- Não amplie escopo. Nada de refatorar o que não está no caminho, nada de renomear `Readout`/`Recipe`/`orchestrator` no código (P13 protege o usuário, não o código).

## Os cinco passos

### Passo 1 — Front: registro de módulos; os quatro readouts viram layouts

Pronto quando:
- Existe `apps/web/src/features/aira-squad/readout-modules/` com um registro `MODULOS` (chave da seção do JSON → `{ componente, adapter, aba, rotulo }`) e um módulo por seção que hoje aparece em algum dos quatro readouts (enquadramento/brief, critérios, cartões de conceito, matriz, ranking, territórios/clusters, riscos, dimensionamento, recomendação, verificação, bastidores por lente — use a tabela §4 da exploração como ponto de partida e complete pelo que os readouts realmente renderizam).
- `DeliverableReadout` compõe a partir de um **layout por forma** (lista ordenada de chaves de módulo + agrupamento em abas) e do registro. `KIND_BY_RECIPE` pode continuar existindo só para escolher o layout; ele deixa de escolher componente.
- Os quatro `*Readout.tsx` viram layouts curtos (alvo: cada um abaixo de 120 linhas) ou somem. Os blocos de `readout-blocks.tsx`/`readout-viz.tsx` ficam onde estão.
- **Paridade visual e de dados:** para cada uma das quatro formas, o mesmo `deliverable.data` de fixture (procure em `apps/web/src/features/aira-squad/**/__fixtures__`, `*.test.tsx` e `lib/aira-squad-mock-data.ts`; se não houver fixture de alguma forma, monte uma a partir do `.context.json` correspondente em `apps/api-ai-squad/crew_data/library/visual-artifacts/`) renderiza as mesmas abas, os mesmos títulos de seção e os mesmos blocos de antes. Escreva um teste que afirme isso por forma (snapshot de estrutura — abas e headings —, não de pixels).
- `readout-print.tsx` e `SquadFilesView.tsx` continuam funcionando (rode os testes deles).
- Testes do web verdes exceto o baseline. Contagem de linhas antes/depois no relatório.

### Passo 2 — Corpus: o contrato se parte em módulos; o motor recebe o exemplo montado

Pronto quando:
- Existe `apps/api-ai-squad/crew_data/library/visual-artifacts/modulos/<slug>/contrato.json` para cada módulo do passo 1 — o pedaço correspondente do `.context.json` de hoje, **byte a byte no conteúdo**, mais um `modulo.yaml` com `nome`, `descricao`, `componente` (a chave do registro do front), `origem: metodo | orquestrador | sistema`, `modes:` (em quais modos de trabalho o dado nasce) e `requer:` (módulos de que depende). Onde a mesma seção existe em dois `.context.json` com forma diferente (compare `conceitos` entre opportunity e ideation), crie dois módulos com slugs distintos e diga no relatório.
- Existe `layout.json` ao lado de cada `readout-x.html` em uso (os 4), listando os slugs de módulo na ordem e o agrupamento em abas — o espelho do layout do front.
- `deliverable.py` ganha **uma** função nova, `_exemplo_montado(rel)`, que lê `layout.json` + os `contrato.json` e devolve o dict que `_load_context_example` devolvia. `_load_context_example` passa a chamá-la quando `layout.json` existe e cai no `.context.json` quando não existe. **`_fragmentos_do_exemplo`, `_SECTION_SOURCES`, `_coerce`, os `_reconcile_*` e o Jinja não mudam.**
- Teste que prova a montagem: para cada um dos 4 templates, `_exemplo_montado(rel) == json.load(readout-x.context.json)` (igualdade profunda, incluindo `_opcionais`). É o teste que garante "o motor não percebe".
- `corpus/parser.py` e `entities.py` passam a ler `modulos/` como coleção (`ModuloDoc`, com `extra="forbid"` como as outras); `graph.py` valida que `componente` de cada módulo existe num registro estático exportado do front (um JSON gerado — crie `scripts/dev/exportar-registro-modulos.mjs` que escreve `apps/api-ai-squad/crew_data/library/visual-artifacts/modulos/_registro-front.json`, e uma guarda que falha se o registro estiver mais velho que os módulos do front). `load_corpus` continua exigindo os mesmos diretórios de hoje; `modulos/` ausente = coleção vazia, não erro.
- Regenere o vault (o hook faz) e crie a entidade `10-entidades/modulo.md` e `20-chaves/chaves-do-modulo.md`.
- Suíte `tests/v2` verde exceto baseline; `load_corpus` sobre o corpus real passa.

### Passo 3 — Autoria: `gera:` no método, as guardas, a aba "Componentes", disponíveis × escolhidos

Pronto quando:
- `parse_method` aceita `gera: [slugs]` no frontmatter (o `visual-artifact:` continua aceito e `none` continua válido; não migre os 43 cards em massa — preencha `gera:` só nos métodos que a tabela §4 liga a um módulo com `origem: metodo`, e liste no relatório quais).
- `SquadDoc` aceita `entregavel.modulos: [slugs]` (opcional; ausente = o layout do template, comportamento atual).
- `graph.py` ganha três guardas, cada uma com teste: (1) todo slug em `gera:` existe em `modulos/` e o módulo tem `origem: metodo`; (2) todo slug em `entregavel.modulos` é alcançável por elenco → agente → método `gera:`, **ou** tem `origem: orquestrador | sistema`; (3) todo `blocos_do_entregavel` de fase que seja slug de módulo está em `entregavel.modulos` do squad (quando declarado) e algum participante da fase tem método que o gera num `mode` compatível. Violação acumula com as outras, como o `validate()` já faz.
- Front, Métodos: uma aba **Componentes** no detalhe do método (`/canvas/library/methods/:slug`), listando os módulos de `gera:` com nome, descrição e o componente renderizado sobre o `exemplo` do contrato (preview real, não placeholder). Strings pela `aira-ux-writing`.
- Front, Squad Studio → seção Entregável (`studio/compose/sections/DeliverableSection.tsx`): duas listas, **disponíveis** (derivados do elenco: agente → método → `gera:`, agrupados por quem os traz, mais os de `origem: orquestrador | sistema`) e **escolhidos** (`entregavel.modulos`). Mover entre elas grava no YAML da aba Code. A revisão de composição (`studio-validate.ts`) ganha: **erro** quando um escolhido não é alcançável; **recomendação** quando um escolhido não é alimentado por nenhuma fase.
- Testes de front para a aba e para a dupla lista; testes de motor para as três guardas. Vault: `chaves-do-metodo.md`, `chaves-do-squad.md`, `chaves-da-fase.md` (Saída) e `glossario.md` atualizados.

### Passo 4 — Integridade: de Python para contrato, módulo a módulo

Pronto quando:
- Cada `contrato.json` ganha um bloco `_regras` **declarativo** com o que é expressável sem código: tipo e faixa por campo (`inteiro 1-5`), obrigatoriedade, cardinalidade mínima, `toda cifra com [fonte:] ou [premissa:]`, enum declarado. Comece pelos módulos onde `deliverable.py` já tem a regra em código e ela é local à seção: matriz (`_defeito_dos_pesos`, `_defeito_da_linha`), dimensionamento (`_sizing_premissa_avisos`), enums (`_normalize_enums_declarados`).
- `deliverable.py` ganha um verificador **genérico** de `_regras` que roda por fragmento depois de `_coerce`/`_normalize` e alimenta o mesmo caminho de defeito/reparo que os `_*_defect` alimentam hoje. A regra em Python correspondente **só sai** quando o teste que a cobria passa com a declarativa; se não houver teste, escreva-o antes, contra uma fixture de sessão real (procure em `tests/v2/fixtures` e nas sessões gravadas que os testes já usam).
- O que é **entre seções** (`_reconcile_decisao`, `_ensure_parity`, `_matriz_parity_defect`, `_ranking_derivado`, `_reconcile_recomendacao`) **não migra**: fica em código, mas cada função passa a declarar em `modulo.yaml` do módulo dono um `reconcilia: [nome-da-funcao]` e a função ganha docstring dizendo de qual módulo é. É rastreabilidade, não reescrita.
- Relatório com a tabela: regra · onde estava · para onde foi (declarativa / ficou em código com nome) · teste que cobre.
- Suíte verde exceto baseline. `alvo-x-hoje.md`: a linha "Contrato de fase mecanicamente conferível" muda de ③ para o que ficou verdadeiro.

### Passo 5 — Só com medição: `_SECTION_SOURCES` derivado de fases × métodos

Este passo **não troca o comportamento**. Pronto quando:
- Existe `secoes_derivadas(squad)` em `deliverable.py`: seção → primitivas, derivada de `entregavel.modulos` × `blocos_do_entregavel` das fases × `gera:` dos métodos dos participantes × `modes` do módulo. É a irmã de `secoes_declaradas`, com a herança dentro.
- Existe um script de medição `apps/api-ai-squad/scripts/medir-secoes.py` que, para cada um dos 4 squads em uso, imprime lado a lado `_SECTION_SOURCES` (medido), `secoes_declaradas` (declarado) e `secoes_derivadas` (derivado), e a lista de seções em que os três divergem, com a primitiva que sobra ou falta em cada uma. Rode e cole a saída no relatório.
- A troca fica **atrás de uma variável de ambiente** `CREW_SECTION_SOURCES=medido|declarado|derivado`, default `medido`. Se, e só se, para as 4 formas em uso `derivado == medido` seção a seção, diga isso no relatório e recomende a troca do default — **não a faça**. Se divergirem, o relatório diz onde e por quê (leia o comentário de `_SECTION_SOURCES` linha a linha: as três decisões que não estão em receita nenhuma precisam de lugar no módulo — `titulo` e `contexto_uma_linha` lendo `synthesis`; `conceitos` lendo `synthesis`; `bastidores` lendo tudo — e a sua recomendação de como representá-las é o entregável deste passo).

## Ao final

Escreva `.tasks/obsidian-vault/50-exploracoes/execucao-2026-09-07/RELATORIO.md` com, por passo: o que ficou pronto (com o hash do commit), o que ficou fora e por quê, as decisões que assumi por você (cada uma com a alternativa que não escolhi), os números antes/depois (linhas dos readouts, contagem de módulos, regras migradas), a saída dos testes (baseline × final, só as diferenças) e a saída do `medir-secoes.py`. Feche com um **checklist de revisão** de no máximo dez itens — o que eu devo abrir e olhar amanhã, na ordem. Atualize `50-exploracoes/modulos-do-entregavel.md`: o frontmatter `estado:` deixa de ser "proposta" e passa a dizer o que virou código. Commite o relatório e o vault por último. Chame `set_summary` do claude-peers no começo ("executando módulos do entregável, passos 1–5, sem supervisão") e no fim.
