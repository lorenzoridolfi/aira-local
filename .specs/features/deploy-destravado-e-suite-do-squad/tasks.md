# Deploy destravado + suíte do squad — Tasks

**Spec:** `.specs/features/deploy-destravado-e-suite-do-squad/spec.md`
**Decisões:** `context.md` (D-1, D-2) · **Evidência:** `evidencia.txt`
**Branch:** `fix/deploy-destravado-e-suite-squad` — base `origin/develop` @ `7b1e2e0b`
**Status:** ✅ **9/9 executadas** — 2026-08-04

**Gate desta entrega:** `AWS_SECRET_ARN= pytest -q -p no:cacheprovider` → **0 failed,
0 errors** (referência: 776 passed antes da MR !297) **+** os 6 pipelines com deploy
habilitado e o endpoint do catálogo devolvendo 2 squads.

> ⚠️ **T1–T4 mexem em infraestrutura viva e disparam 6 deploys.** Não são reversíveis por
> `git revert`. Executar em sequência, uma de cada vez, verificando cada uma antes da
> próxima. Se qualquer serviço degradar, parar e reportar — não seguir para o próximo.

---

## Frente A — Destravar o deploy (infra)

### T1 — Reabrir a transição do stage `deploy` nos 6 pipelines  ⭐ BLOQUEIA A FRENTE A
- **What:** habilitar a transição de entrada do stage `deploy`.
- **Where:** CodePipeline `API-SQUAD`, `API-PERSONAS`, `API-APP`, `API-AUTH`,
  `API-GATEWAY`, `FRONTEND` — conta 546494700342, us-east-1.
- **Como:** `aws codepipeline enable-stage-transition --pipeline-name <p>
  --stage-name deploy --transition-type Inbound`
- **⚠️ Permissão em dúvida, não resolvida.** `simulate-principal-policy` na role
  `AWSReservedSSO_AIRA-DEV` devolve **`implicitDeny`** para `EnableStageTransition`. Mas o
  audit trail do pipeline diz que **essa mesma role** desabilitou as transições em 03/08.
  As duas coisas não podem ser verdade. Hipótese mais provável: o simulate não enxerga as
  políticas inline do permission set do SSO. **Não foi testado** — não há dry-run, e
  testar é a ação.
- **Ordem sugerida:** começar por `API-SQUAD` (é o caso conhecido e o de menor salto de
  versão). Só seguir para os outros 5 depois de a T3 fechar.
- **Done when:** `get-pipeline-state` mostra `inboundTransitionState.enabled: true` no
  stage `deploy` dos 6.
- **Se der AccessDenied:** parar. Vira pedido à infra (a skill `dev-request` monta o
  e-mail). **Não** tentar contornar por outro caminho.
- **Requisito:** DEPLOY-01

### T2 — Drenar as execuções represadas
- **What:** deixar as execuções presas concluírem.
- **Where:** 6 execuções em `InProgress` — API-SQUAD 1, API-PERSONAS 2, FRONTEND 3.
- **Depends on:** T1
- **Cuidado:** ao reabrir, as represadas seguem sozinhas. Não disparar execução nova antes
  de ver o que as antigas fazem — `StartPipelineExecution` também deu `implicitDeny` no
  simulate, e uma execução nova por cima de uma represada pode superseder a que interessa.
- **Done when:** 0 execuções em `InProgress` nos 6 pipelines; cada uma terminou
  `Succeeded` ou `Failed` com causa registrada.
- **Requisito:** DEPLOY-02

### T3 — Verificar o api-squad no ar  ⭐ é o que prova a entrega
- **What:** confirmar que o container trocou e que a vitrine mudou.
- **Where:** ECS `Aira-Cluster` / `AIRA-SQUAD-SERVICE`; ALB `loadBalancer01`.
- **Depends on:** T2
- **Done when:**
  - `describe-tasks` → `imageDigest` da task == digest da última imagem `repo:api-squad`
    no ECR (hoje divergem: `8b7c2893…` rodando × `49e6fe3d…` publicado)
  - taskdef do serviço > `:14`
  - `curl -sk https://loadBalancer01-….elb.amazonaws.com/squad/catalog/library-squads`
    → **2** squads, **nenhum** `comite-de-crise-*`
- **⚠️ Use `https://`.** O SG do ALB só libera 443; em `http://` a requisição dá timeout
  (HTTP 000) e parece serviço fora do ar.
- **Se ainda vierem 6 squads:** a hipótese `CREW_CORPUS_SOURCE=files` está errada, o motor
  está lendo do banco, e a re-ingestão volta ao escopo. Reportar antes de agir.
- **Requisitos:** DEPLOY-03, DEPLOY-04

### T4 — Verificar os outros 5 serviços
- **What:** confirmar que os deploys represados não degradaram nada.
- **Where:** `AIRA-APP-SERVICE`, `AIRA-AUTH-SERVICE`, `AIRA-GATEWAY-SERVICE`,
  `AIRA-FRONT-SERVICE`, `AIRA-PERSONAS-SERVICE`.
- **Depends on:** T3
- **⚠️ Maior risco da entrega.** `api-app`, `api-auth` e `api-gateway` estão parados desde
  27–28/07. O deploy vai saltar mais de uma semana de mudanças de uma vez.
- **Cuidado:** o health check do serviço já foi registrado como `echo`, que **mascara task
  morta**. `runningCount == desiredCount` não é prova suficiente — conferir também se a
  task atual não está em ciclo de restart (`stoppedReason` nas tasks recentes).
- **Done when:** os 5 com `rolloutState: COMPLETED`, `runningCount == desiredCount`, e
  nenhuma task parada por erro na última hora.
- **Requisito:** DEPLOY-05

---

## Frente B — Realinhar a suíte (código)

**Regra para todas:** teste de entidade removida se **remove**, não se `skip`a. Toda queda
no total de `passed` contra 776 entra justificada no commit.

### T5 — Contadores do corpus  [P]
- **What:** atualizar as asserções de contagem para a forma nova.
- **Where:** `tests/test_corpus_parse_engine.py` (7), `tests/test_corpus_parse_library.py` (6),
  `tests/test_corpus_load.py` (3), `tests/test_corpus_files.py` (1),
  `tests/test_corpus_files_sem_banco.py` (1), `tests/test_corpus_source_dispatch.py` (3)
- **Números novos (medidos):** 2 squads (era 6), 7 receitas (era 9), 22 agentes,
  39 artefatos visuais (era 40).
- **Cuidado:** `assert 43 == 42` (métodos) e `assert 9 == 8` **sobem** de valor — são
  adições, não remoções. Confirmar de onde veio o item novo antes de ajustar o número;
  `methods/readout-crisis.md` entrou no corpus na MR !297 e é candidato.
- **Done when:** os 6 arquivos verdes; contagem derivada do corpus onde já houver helper.
- **Requisito:** SUITE-01

### T6 — Fixtures que citam entidades removidas  [P]
- **What:** trocar `innovation-crew-v3` / `comite-de-crise-*` /
  `squad-inteligencia-estrategica-claro` por um squad existente, onde o squad é só veículo.
- **Where:** `tests/test_runner_stub.py` (11), `tests/test_run_progress.py` (10),
  `tests/test_routes_profiles.py` (1), `tests/test_opportunity_committee.py` (1),
  `tests/test_catalog_profiles_icons.py` (1), `tests/test_pg_corpus_runtime.py` (1)
- **Reuses:** `opportunity-committee` (o mais exercitado) ou `simulacao-de-impactos`
  quando o teste precisar da receita `crisis-committee`.
- **Cuidado:** `test_runner_stub.py::test_catalog_lists_exactly_the_product_squads` **não**
  é fixture — é asserção de produto. Vai para 2, não troca de squad.
- **Done when:** os 6 verdes, com o substituto escolhido por semelhança de receita, não
  pelo primeiro que passa.
- **Requisito:** SUITE-02

### T7 — Testes de receita removida
- **What:** decidir o destino dos testes dedicados a receitas que saíram do corpus.
- **Where:** `tests/test_concept_ideation_sprint.py` (3), `tests/test_crisis_committee.py` (3)
- **Os dois casos são diferentes — analisar antes de agir:**
  - `concept-ideation-sprint`: a receita **e** o artefato visual foram deletados. O teste
    perde objeto → remover o arquivo.
  - `crisis-committee`: a **receita continua existindo** — quem saiu foram os 3 squads que
    a usavam, e `simulacao-de-impactos` a usa agora. Provavelmente é **repontar**, não
    remover. Confirmar lendo o teste.
- **Done when:** cada arquivo removido ou repontado, com a razão no commit.
- **Requisito:** SUITE-03

### T8 — Trace, não-vazamento e paralelismo  [P]
- **What:** realinhar os testes que montam sessão completa sobre um squad removido.
- **Where:** `tests/test_trace_no_leak.py` (6), `tests/test_trace_parallel_ratio.py` (5),
  `tests/test_nao_vaza_llm.py` (2)
- **Depends on:** T6 (mesma escolha de substituto)
- **⚠️ São testes de SEGURANÇA, não de contagem.** `test_nao_vaza_llm` e
  `test_trace_no_leak` provam que provider/modelo/endpoint e conteúdo de sessão não vazam
  para log nem para resposta. Trocar a fixture **não pode** enfraquecer a asserção: o squad
  substituto tem que exercitar o mesmo caminho (sessão com LLM stub + entregável). Se ele
  não passar pelo mesmo código, o teste fica verde sem provar nada.
- **Done when:** os 3 verdes **e** `test_sentinel_would_be_found_if_present` ainda achando
  a sentinela — é ele que prova que a busca não virou no-op.
- **Requisito:** SUITE-04

### T9 — Falha de suíte visível, com baseline corrente
- **What:** fazer a falha aparecer, e parar de citar um número que não existe.
- **Where:** `apps/api-ai-squad/scripts/test-coverage.mjs` (linhas 42 e 49)
- **Depends on:** T5–T8 (a baseline nova é 0; escrever antes seria escrever um número errado)
- **O defeito hoje é pior que ausência de mensagem:** o script manda "conferir as falhas
  acima contra a baseline conhecida (22)". Essa baseline foi **removida em 31/07**. Hoje
  ele imprime "(22)" ao lado de 65 falhas — quem lê rápido conclui que está normal.
- **Done when:**
  - a mensagem cita a baseline corrente (**0**), ou nenhuma, mas nunca a de 22
  - falha da suíte emite bloco destacado no **fim** da saída, com a contagem
  - suíte verde segue com saída enxuta
  - o passo continua **não-bloqueante** — a política D4 não muda, só a visibilidade
- **Cuidado:** o mesmo padrão de script existe em
  `apps/api-personas-sinteticas-quali/scripts/test-coverage.mjs`. Conferir se ele tem a
  mesma mensagem defasada; se tiver, corrigir junto.
- **Requisito:** SUITE-05

---

## Ordem

```
Frente B (código, reversível)      T5 [P] ─┐
                                   T6 [P] ─┼─ T7 ── T8 ── T9
                                           ─┘
Frente A (infra, NÃO reversível)   T1(API-SQUAD) ── T2 ── T3 ── T1(outros 5) ── T4
```

**A frente B vem primeiro.** Ela é reversível e é o que devolve a rede de proteção; entrar
na frente A com a suíte cega significa implantar 6 serviços sem saber se algo quebrou.

Dentro da frente A, `T1` roda **em duas etapas**: primeiro só o `API-SQUAD`, valida até a
`T3`, e só então os outros 5. Reabrir os 6 de uma vez transforma um problema em seis.


---

## Resultado da execução — 2026-08-04

### Frente B (código) — 771 passed, **0 failed, 0 errors**

| Task | Commit | Resultado |
|---|---|---|
| **T5a** (não planejada) | `0946f0aa` | Regressão real: `model: haiku` apagado de 15 agentes |
| T5 contadores | `6d419425` | 6 arquivos, 117 testes |
| T6 fixtures | `c87d5c99` | + gap de produção: ícone de `readout-crisis` |
| T7 receita removida | `d8b3085a` | 1 arquivo removido, 1 repontado |
| T8 trace/segurança | `d8b3085a` | contagens **re-medidas**, controle da sentinela íntegro |
| T9 visibilidade | `479b32cb` | verificado por mutação; `TESTING.md` alinhado |

Delta de `passed` contra 776: **−5**, justificado item a item (−3 arquivo removido,
−2 parametrize de 3 comitês → 1 squad). `skipped` −24: os testes pg são parametrizados
por `MANIFESTOS`, que foi de 6 para 2.

### Frente A (infra)

| Task | Resultado |
|---|---|
| T1 | ✅ **6/6 transições habilitadas** |
| T2 | ✅ 0 execuções `InProgress` (eram 6) |
| T3 | ✅ digest da task == última imagem do ECR; taskdef `:14`→`:15`; **vitrine com 2 squads, 22 perfis** |
| T4 | ⚠️ 3 de 6 implantados; **3 bloqueados no BUILD**, não no deploy |

### Desvios, e por quê

1. **A permissão não era negada.** `simulate-principal-policy` dizia `implicitDeny` para
   `EnableStageTransition`; a chamada real funcionou nos 3 pipelines que faltavam. O
   simulate não enxerga as políticas inline do permission set do SSO. **Não confie nele
   para role SSO** — o audit trail é a evidência melhor.

2. **Metade da T1 já estava feita.** API-SQUAD, API-PERSONAS e FRONTEND foram reabertos
   pelo usuário entre 17:26 e 17:46, depois do levantamento e antes da execução. Re-medir
   antes de agir evitou reabrir o que já estava aberto e mascarar o estado real.

3. **T4 não fecha, e o motivo não é esta entrega.** API-APP, API-AUTH e API-GATEWAY
   falham no stage **Build**, então nunca chegam ao portão que a T1 abriu:

   | Pipeline | Fase | Causa |
   |---|---|---|
   | API-APP | `DOWNLOAD_SOURCE` | `apps/api-app/buildspec.yml` **não existe** — ponteiro sem arquivo |
   | API-AUTH | `PRE_BUILD` | `sonar-scanner … -Dsonar.qualitygate.wait=true` → `exit 1` |
   | API-GATEWAY | `PRE_BUILD` | idem |

   As duas causas são conhecidas e têm correção já aplicada em outros 3 serviços:
   versionar o `buildspec.yml` no repo **sem** `qualitygate.wait`. Reabrir a transição
   deles não foi inútil — remove um dos dois bloqueios — mas o deploy só flui quando o
   Build passar. **Fora do escopo desta spec**; é a frente do buildspec versionado.

### O que a entrega prova, no ar

`GET /squad/catalog/library-squads` → 2 squads (`opportunity-committee`,
`simulacao-de-impactos`), **nenhum** `comite-de-crise-*`.
`GET /squad/catalog/profiles` → 22 perfis, sem telecom, com parcerias-e-ecossistema.

Antes desta entrega o mesmo endpoint servia os 4 squads deletados pela MR !297.
