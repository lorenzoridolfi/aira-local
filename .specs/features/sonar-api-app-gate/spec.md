# Gate do Sonar do `api-app` — do ERROR ao verde

> **Projeto Sonar:** `Aira-Plataform-Dev-Api-App` · https://sonarlab.mjv.com.br
> **Serviço:** `apps/api-app` · **Branch:** `fix/sonar-api-app-gate` (a partir de `origin/develop@7b1e2e0b`)
> **Worktree:** `/Users/user/Projetos/Aira/Plataform-sonar-api-app`
> **Retrato que originou esta spec:** análise `2026-08-04T14:51 UTC` — números medidos em
> [`inventario.md`](./inventario.md)

---

## Problem Statement

O gate do `api-app` está em **ERROR** com **4 das 15 condições** reprovando — e nenhuma delas é
defeito de código (`bugs = 0`, `vulnerabilities = 0`, `high_issues = 0`). São cobertura
(59,3% overall / 55,4% em código novo, contra limite de 80%), 4 hotspots nunca revisados e **um
único** _code smell_ MEDIUM.

Só que o problema mais caro não aparece no painel: **o CI do `API-APP` está morto**. O CodeBuild
aponta para `apps/api-app/buildspec.yml`, arquivo que não existe no repositório — os dois builds de
hoje morreram em `DOWNLOAD_SOURCE`, e o último deploy do serviço é de **27/07**. O 59,3% publicado
veio de um scan da máquina de um desenvolvedor, não do pipeline. Enquanto isso não for consertado,
**nenhuma correção desta spec chega ao painel nem à AWS**.

## Goals

- [ ] `alert_status` do projeto = **OK** (as 4 condições fechadas)
- [ ] `coverage` ≥ 80% e `new_coverage` ≥ 80%, medidos **pelo CI**, não por scan local
- [ ] `security_hotspots_reviewed` fora da lista de condições (zero hotspots) — sem depender de
      permissão que o time não tem
- [ ] `software_quality_medium_issues` = 0
- [ ] Build do `API-APP` voltando a `SUCCEEDED`, com a configuração do scanner **versionada no repo**

## Out of Scope

| Item                                                             | Motivo                                                                                               |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Migrar o `api-app` para ESM                                      | Único caminho de satisfazer o `S7785` ao pé da letra; desproporcional ao ganho (1 issue MEDIUM)      |
| `API-AUTH` e `API-GATEWAY` (mesmo ponteiro sem arquivo)          | Mesma pendência B2, serviços diferentes — spec própria                                               |
| Transições de deploy desabilitadas nos 6 pipelines               | Bloqueio de infra a montante; o build voltar a `SUCCEEDED` já é o alvo aqui                          |
| As 16 issues LOW/INFO (`S4325`, `S1874`, `S1135`, `S7786`)       | Nenhuma reprova condição do gate; entram só se saírem de graça no caminho                            |
| `cognitive_complexity` (641)                                     | Nenhuma condição do gate mede isso hoje                                                              |
| Corrigir o comportamento de negócio dos ~44 e2e que devolvem 401 | Se o diagnóstico revelar bug de produção, vira registro e spec própria — aqui o alvo é a suíte rodar |

---

## Contexto que muda a execução

**⚠️ Há outra pessoa trabalhando neste mesmo alvo, agora.** A branch `feat/sonarqube_api_app`
(Lucas Henriques) está mergeada em `develop` e `homolog`, com commit de **hoje 14:51 BRT**. O que já
entrou: `@vitest/coverage-v8` instalado, bloco `coverage` no `vitest.config.ts`,
`vitest.coverage.config.ts` agregando as 3 suítes, os scripts `test:coverage` / `test:coverage:unit`,
e dois documentos — `docs/security/COVERAGE_API_APP.md` e `docs/security/SECURITY_HOTSPOTS_API_APP.md`.
**Esta spec parte disso, não refaz.** Antes de qualquer tarefa: rebase em `origin/develop` e conferir
se o inventário ainda descreve o estado.

**⚠️ O retrato do painel já pode estar velho.** O commit `8369da01` é de 17:51 UTC; a análise, de
14:51 UTC. Toda tarefa de cobertura deve re-medir localmente antes de decidir onde escrever teste.

**⚠️ `new_code_period = PREVIOUS_VERSION`.** Refactor conta como código novo. Extrair helper de um
trecho descoberto cria linha nova descoberta e pode derrubar `new_coverage` — a condição mais barata
de fechar. Conferir o inventário **por regra e por arquivo**, nunca pelo total.

---

## User Stories

### P1: CI do `API-APP` volta a rodar, com o scanner versionado ⭐ MVP

**User Story**: Como time da Aira, quero que o pipeline do `api-app` construa e publique a análise a
partir de `homolog`, para que correção de qualidade chegue ao painel e ao ambiente sem ninguém rodar
scanner na própria máquina.

**Why P1**: É o único item que **bloqueia todos os outros**. Sem ele, fechar as 4 condições produz um
resultado que não é reproduzível pelo CI e desaparece na próxima análise oficial. Também é o que
destrava o deploy, parado desde 27/07.

**Acceptance Criteria**:

1. WHEN o CodeBuild `API-APP` roda sobre `homolog` THEN a fase `DOWNLOAD_SOURCE` SHALL concluir, e o
   build SHALL terminar `SUCCEEDED`.
2. WHEN o buildspec versionado é aplicado THEN ele SHALL gerar o `lcov` **antes** de chamar o
   `sonar-scanner`, e a análise publicada SHALL trazer `coverage` diferente de `0,0%`.
3. WHEN o buildspec instala o scanner THEN a versão SHALL estar **pinada** — o `npm install -g
sonar-scanner` sem pin dá `exit 127` desde a 5.0.0.
4. WHEN o gate estiver em ERROR THEN o build **NÃO** SHALL falhar por causa disso — `sonar.qualitygate.wait`
   SHALL estar ausente, como nos outros três serviços.
5. WHEN a configuração do scanner for lida THEN ela SHALL vir de `apps/api-app/sonar-project.properties`
   versionado, não de flags `-D` inline.
6. WHEN a guarda `scripts/dev/sonar-buildspec-check.mjs` for estendida com o alvo `api-app` — hoje o
   registro `ALVOS` só conhece `api-ai-squad`, `web` e `api-personas` — THEN
   `pnpm sonar:check-buildspec --target=api-app` SHALL passar, e a guarda SHALL rodar dentro do
   próprio CI.

**Independent Test**: merge em `homolog` → build `API-APP` fecha `SUCCEEDED` → o painel mostra
análise nova com `revision` apontando para o commit de `homolog` (hoje o campo vem vazio, marca do
scan local).

---

### P1: `new_coverage` ≥ 80%

**User Story**: Como responsável pela qualidade, quero que o código escrito desde 30/07 tenha
cobertura, para que a condição de código novo — a mais barata das quatro — pare de reprovar.

**Why P1**: São **33 linhas**. 48 das 66 descobertas estão em dois arquivos, e o `chat.gateway.ts`
sozinho (29) já resolve a condição.

**Acceptance Criteria**:

1. WHEN o CI publica a análise THEN `new_coverage` SHALL ser ≥ 80%.
2. WHEN os testes de `chat.gateway.ts` e `plan.entity.ts` rodam THEN SHALL passar sem Postgres, no
   mesmo comando do gate default.
3. WHEN um teste é escrito só para "pintar linha" sem exercer comportamento THEN SHALL ser rejeitado
   na revisão — critério de aceite é comportamento coberto, não percentual.

**Independent Test**: `pnpm --filter api-app test:coverage` local mostra os arquivos-alvo acima de
80% e a suíte verde.

---

### P1: `software_quality_medium_issues` = 0

**User Story**: Como responsável pela qualidade, quero que o único _code smell_ MEDIUM saia do
inventário, para fechar a condição sem tocar na arquitetura do serviço.

**Why P1**: É **uma issue**, de 5 minutos de esforço declarado — mas com uma armadilha: o
`void bootstrap()` do `main.ts:51` não tem como virar _top-level await_, porque
`@aira/tsconfig/nest.json` fixa `"module": "CommonJS"`.

**Acceptance Criteria**:

1. WHEN o scanner passa a receber `sonar.typescript.tsconfigPath` THEN o resultado SHALL ser medido —
   se a regra parar de disparar, o custo é zero e o caminho acaba aqui.
2. WHEN a hipótese acima falhar THEN a supressão SHALL ir para o `sonar-project.properties`
   versionado via `sonar.issue.ignore.multicriteria`, com comentário explicando o `CommonJS`.
3. WHEN um `multicriteria` for declarado THEN SHALL existir **uma única** chave `multicriteria` no
   arquivo — declarar de novo desativa a anterior **em silêncio**.
4. WHEN a análise seguinte publicar THEN `software_quality_medium_issues` SHALL ser 0.

**Independent Test**: scan local contra o sonarlab (ou a instância local do compose) com e sem a
mudança, comparando a contagem da regra `typescript:S7785`.

---

### P1: `security_hotspots_reviewed` fecha pelo código

**User Story**: Como responsável pela segurança, quero que os 4 hotspots deixem de ser marcados
porque o código mudou, para não depender de uma permissão de painel que o time não tem.

**Why P1**: `canChangeStatus: false` foi **medido hoje** no token do usuário — classificar pelo
painel está fora de alcance. Zerando os hotspots, a métrica some e a condição sai da lista do gate
(comportamento medido em 03/08 no `apps/web`). Dos quatro, o `requireTLS` é hardening real.

**Acceptance Criteria**:

1. WHEN o mailer monta o transporte SMTP THEN SHALL usar `requireTLS: true`, falhando fechado se o
   STARTTLS não subir (`S5332`).
2. WHEN o jitter de backoff do upload multipart é calculado THEN SHALL usar fonte criptográfica
   (`crypto.randomInt`) em vez de `Math.random()` (`S2245`).
3. WHEN o `SET LOCAL ivfflat.probes` é montado THEN o valor interpolado SHALL passar por validação
   numérica explícita (`S2077`).
4. WHEN um e-mail é validado THEN a regex SHALL ser reescrita sem quantificadores ambíguos,
   preservando o comportamento atual (`S5852`).
5. WHEN a análise seguinte publicar THEN `security_hotspots` SHALL ser 0 e a condição
   `security_hotspots_reviewed` SHALL **desaparecer** da lista do gate.
6. WHEN qualquer uma das 4 mudanças alterar comportamento observável THEN SHALL existir teste que
   prove o comportamento preservado — em especial a regex de e-mail.

**Independent Test**: scan local antes/depois mostrando `security_hotspots` 4 → 0, e a suíte verde.

---

### P2: `coverage` overall ≥ 80% — destravar integração e e2e

**User Story**: Como time, quero que as suítes de integração e e2e voltem a rodar e entrem no lcov
agregado, para que os controllers, gateways, guards e repositories que hoje aparecem em 0% passem a
contar.

**Why P2**: É o item mais caro (~506 linhas) e o único que **não depende de escrever teste novo**:
**70 arquivos em 0% concentram 792 das 1.087 linhas descobertas** — 73% do buraco — e são exatamente
o que integração/e2e exercita. O agregado (`vitest.coverage.config.ts`) já existe e já roda 817
testes num único `vitest run`; **60 falham** por duas causas conhecidas. Sem esta história o gate
**não** fica verde; ela é P2 apenas porque as outras três fecham antes e de forma independente.

**Acceptance Criteria**:

1. WHEN a suíte de integração roda THEN os 16 testes que hoje falham por
   `new PrismaClient({ datasources: … })` — opção removida no Prisma 7.8 — SHALL passar usando o
   adapter `PrismaPg`, padrão já adotado em `tenant-tools-cascade.spec.ts` e `internal-users.spec.ts`.
2. WHEN a suíte e2e roda THEN a causa dos ~44 testes que recebem 401 onde esperam 200 SHALL estar
   diagnosticada e corrigida **no setup de auth/roles/env**, ou explicitamente registrada como bug de
   produção se for isso que o diagnóstico mostrar.
3. WHEN `pnpm --filter api-app test:coverage` roda com Postgres de teste no ar THEN as 3 suítes
   SHALL passar e produzir **um** `coverage/lcov.info` agregado.
4. WHEN o CI roda THEN o comando de cobertura usado SHALL ser o agregado — e, se a infraestrutura do
   CI não permitir subir Postgres, isso SHALL ser registrado como bloqueio **antes** de escrever
   teste unitário como substituto.
5. WHEN o CI publica a análise THEN `coverage` SHALL ser ≥ 80%.
6. WHEN o ganho medido do destravamento não alcançar os 80% THEN o déficit SHALL ser fechado por
   teste unitário nos arquivos do topo do inventário, na ordem de linhas descobertas.

**Independent Test**: rodar o agregado localmente com `DATABASE_URL` do Postgres de teste e comparar
o percentual de linhas antes/depois do destravamento — o ganho é medido, não estimado.

---

## Edge Cases

- WHEN o CI não conseguir subir Postgres para integração/e2e THEN a cobertura agregada SHALL cair
  para o valor da unit (~62%) **em silêncio** — o buildspec SHALL falhar alto ou registrar o
  fallback, nunca publicar o número menor como se fosse o agregado.
- WHEN o scan local for publicado durante o trabalho THEN ele SHALL **sobrescrever** a análise
  oficial (edição Community não tem branch) — não publicar scan local depois que o CI estiver de pé.
- WHEN uma correção de hotspot mudar a regex de e-mail THEN endereços hoje aceitos SHALL continuar
  aceitos e os rejeitados, rejeitados.
- WHEN o refactor de qualquer história criar linha nova descoberta THEN `new_coverage` SHALL ser
  re-conferida antes de dar a condição por fechada.
- WHEN a análise chegar sem `revision` THEN é sinal de scan local, não do CI — o critério de aceite
  do P1 **não** SHALL ser dado por atendido.
- WHEN o `develop` avançar com trabalho do Lucas THEN esta branch SHALL rebasear antes de medir
  qualquer número.

---

## Requirement Traceability

| ID      | História                                           | Condição do gate que fecha       | Status  |
| ------- | -------------------------------------------------- | -------------------------------- | ------- |
| SAPP-01 | P1 CI                                              | — (habilita todas)               | Pending |
| SAPP-02 | P1 CI — `lcov` antes do scanner                    | `coverage`, `new_coverage`       | Pending |
| SAPP-03 | P1 CI — pin do scanner                             | —                                | Pending |
| SAPP-04 | P1 CI — sem `qualitygate.wait`                     | —                                | Pending |
| SAPP-05 | P1 CI — `sonar-project.properties` versionado      | —                                | Pending |
| SAPP-06 | P1 CI — guarda `--target=api-app`                  | —                                | Pending |
| SAPP-07 | P1 new_coverage — `chat.gateway.ts`                | `new_coverage`                   | Pending |
| SAPP-08 | P1 new_coverage — `plan.entity.ts` e resíduo       | `new_coverage`                   | Pending |
| SAPP-09 | P1 medium — medir `tsconfigPath`                   | `software_quality_medium_issues` | Pending |
| SAPP-10 | P1 medium — supressão justificada do `S7785`       | `software_quality_medium_issues` | Pending |
| SAPP-11 | P1 hotspot — `requireTLS` (`S5332`)                | `security_hotspots_reviewed`     | Pending |
| SAPP-12 | P1 hotspot — `crypto.randomInt` (`S2245`)          | `security_hotspots_reviewed`     | Pending |
| SAPP-13 | P1 hotspot — guard numérico (`S2077`)              | `security_hotspots_reviewed`     | Pending |
| SAPP-14 | P1 hotspot — regex de e-mail (`S5852`)             | `security_hotspots_reviewed`     | Pending |
| SAPP-15 | P2 coverage — adapter Prisma na integração         | `coverage`                       | Pending |
| SAPP-16 | P2 coverage — diagnóstico e correção do 401 no e2e | `coverage`                       | Pending |
| SAPP-17 | P2 coverage — agregado no CI                       | `coverage`                       | Pending |
| SAPP-18 | P2 coverage — déficit residual por unitário        | `coverage`                       | Pending |

**Cobertura:** 18 requisitos, 0 mapeados para tarefas (fase Tasks ainda não executada).

---

## Success Criteria

- [ ] `alert_status = OK` no `Aira-Plataform-Dev-Api-App`, numa análise **com `revision`** — ou seja,
      publicada pelo CI
- [ ] Build `API-APP` `SUCCEEDED` a partir de `homolog`, com `apps/api-app/buildspec.yml` e
      `apps/api-app/sonar-project.properties` no repositório
- [ ] `coverage` ≥ 80% e `new_coverage` ≥ 80%
- [ ] `security_hotspots` = 0 (a condição `security_hotspots_reviewed` some da lista)
- [ ] `software_quality_medium_issues` = 0
- [ ] Nenhuma condição hoje **verde** vira vermelha — conferir as 15, não só as 4
- [ ] Suíte do `api-app` verde no comando que o CI executa, sem teste `skip` novo
