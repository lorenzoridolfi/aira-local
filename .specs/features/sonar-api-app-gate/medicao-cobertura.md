# Medição da cobertura agregada (T6)

> **Quando:** 2026-08-04, worktree `Plataform-sonar-api-app`, branch `fix/sonar-api-app-gate@a1dfa376`
> **Comando:** `pnpm --filter api-app test:coverage` (unit + integração + e2e num único run)
> **Ambiente:** Node 24.15.0, Postgres local `aira-postgres` (`pgvector/pgvector:pg16`)
> **Fonte dos números:** o próprio `apps/api-app/coverage/lcov.info` — é o arquivo que o
> `sonar.javascript.lcov.reportPaths` entrega ao scanner.

---

## As três suítes, antes e depois da Fase 0+1

| Suíte        | Antes (`origin/develop@7b1e2e0b`)                     | Depois                                       |
| ------------ | ----------------------------------------------------- | -------------------------------------------- |
| unit         | 117 arquivos · 709 testes ✅                          | 117 · 709 ✅                                 |
| integração   | 9 arquivos · **16 falhas**, 12 passes, **25 skipped** | 9 · **53 passes**, 0 falha, 0 skip           |
| e2e          | 9 arquivos · **44 falhas**, 11 passes                 | 9 · **56 passes**, 0 falha                   |
| **agregado** | 135 arquivos · **60 falhas** · **nenhum lcov gerado** | **135 · 818 passes · 0 falha · lcov gerado** |

O teste a mais no e2e (55 → 56) é o que prova que sem `x-gateway-token` a resposta é 401.

---

## O número

| Métrica                                       |    Antes (só unit) |      Depois (agregado) |
| --------------------------------------------- | -----------------: | ---------------------: |
| Linhas                                        | 62,39% (1744/2795) | **71,63%** (2002/2795) |
| Branches                                      |             52,43% |  **57,66%** (783/1358) |
| **Composto** (fórmula do `coverage` do Sonar) |             ~59,3% | **67,06%** (2785/4153) |

O `coverage` do Sonar não é a cobertura de linha: é
`(linhas cobertas + condições cobertas) / (linhas a cobrir + condições)`. Por isso o painel
mostrava 59,3% com `line_coverage` de 62,6% — o branch puxa para baixo. A projeção acima usa a
mesma fórmula sobre o lcov novo.

### ⭐ O destravamento sozinho NÃO fecha o gate

```
67,06%  ──────────────────────────────────────►  80%
                                        faltam 537
```

Para `coverage ≥ 80` são necessárias **3.322** unidades cobertas (linhas + condições) das 4.153
totais. Há **2.785**. **Faltam 537.** Restam 109 arquivos com algo descoberto, somando 1.368
unidades.

> A estimativa da spec ("~506 linhas") foi feita em cima de `uncovered_lines` do painel, que
> ignora as condições. Medido pela fórmula real, o buraco inicial era de ~1.508 unidades; o
> destravamento fechou ~971. A ordem de grandeza do que sobra é a mesma — mas o número que vale
> é este.

---

## Onde o destravamento entregou — e onde não

Os 16 arquivos do topo do inventário original, em cobertura de **linha**:

| Antes |    Depois | Arquivo                                                                       |
| ----: | --------: | ----------------------------------------------------------------------------- |
|  0,0% | **92,6%** | `presentation/email-templates/email-templates.controller.ts`                  |
| 23,3% | **46,7%** | `presentation/admin/customers/customers.controller.ts`                        |
|  0,0% | **40,0%** | `presentation/workspaces/workspace-documents.controller.ts`                   |
|  0,0% | **32,0%** | `infrastructure/persistence/prisma-tenant-usage.repository.ts`                |
|  0,0% | **22,2%** | `infrastructure/llm/bedrock-llm.adapter.ts`                                   |
|  0,0% | **21,1%** | `infrastructure/persistence/prisma-document.repository.ts`                    |
|  0,0% | **16,3%** | `application/chat/chat-response.usecase.ts`                                   |
|  0,0% | **16,0%** | `presentation/documents/documents.controller.ts`                              |
|  0,0% |      6,1% | `presentation/chat/chat.gateway.ts`                                           |
|  0,0% |      4,5% | `application/chat/chat.service.ts`                                            |
|  0,0% |      4,2% | `infrastructure/text/textract.adapter.ts`                                     |
| 38,8% |     36,8% | `domain/plan/plan.entity.ts`                                                  |
|  0,0% |  **0,0%** | `infrastructure/queue/document-indexing.worker.ts`                            |
|  0,0% |  **0,0%** | `presentation/chat/guards/ws-jwt.guard.ts`                                    |
|  0,0% |  **0,0%** | `main.ts`                                                                     |
|  0,0% |  **0,0%** | `infrastructure/persistence/internal-audit/mock-internal-audit.repository.ts` |

⭐ **O padrão é nítido e reorienta a T16:** o que o e2e exercita são **controllers HTTP** — e
esses subiram muito. O que ele **não** toca continua exatamente em 0%:

- `chat.gateway.ts` e `ws-jwt.guard.ts` — **WebSocket**, e o e2e só fala HTTP;
- `document-indexing.worker.ts` — **fila**, roda fora do ciclo de request;
- `main.ts` — o **bootstrap**, que teste nenhum executa;
- `mock-internal-audit.repository.ts` — mock de produção sem chamador nos testes.

Nada disso vai ser resgatado por mais integração ou e2e. **É teste unitário ou não é nada.**

⚠️ `plan.entity.ts` **caiu** de 38,8% para 36,8%: o denominador cresceu (57 → 125 unidades ao
contar condições) sem cobertura nova. Não é regressão de teste — é a métrica composta expondo
branches que a contagem por linha escondia.

---

## Os 9 arquivos que fecham os 537

Cobrir os 9 primeiros da lista já soma o necessário. Nenhum depende de banco:

| falta | total |  cob. | arquivo                                                        | por que está descoberto            |
| ----: | ----: | ----: | -------------------------------------------------------------- | ---------------------------------- |
|   109 |   114 |  4,4% | `presentation/chat/chat.gateway.ts`                            | WebSocket — fora do alcance do e2e |
|    79 |   125 | 36,8% | `domain/plan/plan.entity.ts`                                   | entidade de domínio, puro unitário |
|    69 |    77 | 10,4% | `application/chat/chat-response.usecase.ts`                    | use case de chat                   |
|    61 |    61 |  0,0% | `infrastructure/queue/document-indexing.worker.ts`             | worker de fila                     |
|    53 |    90 | 41,1% | `presentation/admin/customers/customers.controller.ts`         | ramos de erro não exercitados      |
|    46 |    46 |  0,0% | `presentation/chat/guards/ws-jwt.guard.ts`                     | guard de WebSocket                 |
|    41 |    51 | 19,6% | `infrastructure/persistence/prisma-tenant-usage.repository.ts` | repositório                        |
|    41 |    45 |  8,9% | `presentation/documents/documents.controller.ts`               | controller                         |
|    41 |    42 |  2,4% | `application/chat/chat.service.ts`                             | serviço de chat                    |

**O domínio de chat sozinho (gateway + guard + use case + service) vale 265 das 537** — quase
metade. É o alvo com melhor retorno, e é o mesmo arquivo que domina o `new_coverage`.

---

## Consequências para as tarefas seguintes

1. **T11 (`chat.gateway.ts`) ficou mais valiosa, não menos.** O destravamento levou o arquivo a
   apenas 6,1%: as 29 linhas novas descobertas continuam lá, e ele lidera **as duas** condições
   de cobertura ao mesmo tempo.
2. **T12 (`plan.entity.ts`)**: 79 unidades descobertas, todas alcançáveis por unitário puro.
3. **T16 deixa de ser "escrever teste até dar 80%"** e passa a ter alvo nominal: os 9 arquivos da
   tabela acima, priorizando o domínio de chat.
4. **T14 (buildspec)**: o agregado exige Postgres **migrado**. `prisma migrate deploy` roda no
   `globalSetup` do e2e, mas a suíte de integração **não** tem globalSetup (ver a armadilha do
   `prisma/seed.ts` registrada no `tasks.md`) — no CI o migrate tem que ser passo explícito
   **antes** de `test:coverage`.
5. **`reportOnFailure` deve entrar na config de cobertura do `api-app`.** O `apps/web` já usa
   (`vitest.config.ts:35`, com o comentário "sem isto, UMA falha na suíte apaga o relatório
   inteiro e o CI publica 0%") e o `api-app` não. Foi exatamente esse o modo de falha medido na
   fase de design: com 60 falhas, o `coverage/lcov.info` não era escrito.
