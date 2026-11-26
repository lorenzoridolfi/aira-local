# Medições A/B/C — `Aira-Plataform-Dev-Api-Gateway`

Instância: SonarQube **26.2.0.119303-community** local (`http://localhost:9000`), paridade exata com o `sonarlab.mjv.com.br`.
Commit base: `d624a7eb` (idêntico em `develop` e `origin/homolog`).

> ⚠️ Toda medição aqui é **local**. O sonarlab é Community (sem branches) e uma análise
> publicada de máquina local **sobrescreve o veredito oficial** — a assinatura disso é uma
> análise **sem `revision`**. Ver V2 no [`design.md`](./design.md).

---

## A — baseline sem `sonar-project.properties` (2026-08-04)

Reproduz a invocação que o CodeBuild fazia no build #33: `sonar.sources` apontando para
`src` e **nada** declarando os testes.

```
docker run --rm --network plataform_aira \
  -e SONAR_HOST_URL=http://sonarqube:9000 -e SONAR_TOKEN=… \
  -v "$PWD/apps/api-gateway:/usr/src" \
  sonarsource/sonar-scanner-cli:12.1.0.3233_8.0.1 \
  -Dsonar.projectKey=Aira-Plataform-Dev-Api-Gateway \
  -Dsonar.sources=src \
  -Dsonar.javascript.lcov.reportPaths=coverage/lcov.info \
  -Dsonar.scm.disabled=true
```

`No LCOV files were found using coverage/lcov.info` — de propósito, para reproduzir o remoto,
onde nenhum comando do build gerava o arquivo.

| Métrica | Local (A) | Remoto (30/07) | Bate? |
| --- | --- | --- | --- |
| `ncloc` | 1918 | 1918 | ✅ |
| `lines` | 2611 | 2611 | ✅ |
| `coverage` | 0.0 | 0.0 | ✅ |
| `line_coverage` | 0.0 | 0.0 | ✅ |
| `duplicated_lines` | 220 | — | — |
| `duplicated_lines_density` | 8.4 | 8.4 | ✅ |
| `security_hotspots` | 12 | 12 | ✅ |
| `software_quality_high_issues` | 12 | 12 | ✅ |
| `software_quality_medium_issues` | 4 | 4 | ✅ |
| `software_quality_low_issues` | 12 | — | — |
| `software_quality_security_rating` | 5.0 (E) | 5.0 (E) | ✅ |
| `software_quality_reliability_rating` | 3.0 (C) | 3.0 (C) | ✅ |
| `vulnerabilities` | 1 | 1 | ✅ |
| `code_smells` | 29 | 29 | ✅ |

**Veredito: o harness local reproduz o remoto número por número.** As deltas medidas daqui
para frente são atribuíveis à mudança, não ao ambiente.

> Nota operacional: o `docker compose` do worktree tem project name próprio
> (`spec-sonar-api-gateway`) e colide com os containers do checkout principal (`plataform`).
> Por isso o scan foi feito com `docker run --network plataform_aira` em vez de
> `docker compose run`. O `pnpm sonar:scan --target=api-gateway` funciona normalmente a
> partir do checkout principal.

---

## B — com `sonar-project.properties` e lcov (2026-08-04)

Única mudança em relação a A: o arquivo `apps/api-gateway/sonar-project.properties`
existe (com `sonar.test.inclusions=src/**/*.spec.ts`) e o `coverage/lcov.info` foi gerado
por `pnpm --filter api-gateway run test:coverage` (127 testes verdes, 83,65% de linha).
Nenhuma linha de código de produção foi tocada.

| Métrica | A | **B** | Delta |
| --- | --- | --- | --- |
| `ncloc` | 1918 | **772** | −1146 |
| `lines` | 2611 | 1110 | −1501 |
| `coverage` | 0.0 | **82.8** | **+82,8 → ✅ passa o limite de 80** |
| `line_coverage` | 0.0 | 83.8 | +83,8 |
| `duplicated_lines` | 220 | **0** | −220 |
| `duplicated_lines_density` | 8.4 | **0.0** | **−8,4 → ✅** |
| `security_hotspots` | 12 | **1** | −11 |
| `software_quality_high_issues` | 12 | 11 | −1 |
| `software_quality_medium_issues` | 4 | 3 | −1 |
| `software_quality_low_issues` | 12 | 2 | −10 |
| `software_quality_security_rating` | 5.0 (E) | **1.0 (A)** | **E→A → ✅** |
| `software_quality_reliability_rating` | 3.0 (C) | 3.0 (C) | inalterado |
| `vulnerabilities` | 1 | **0** | −1 |
| `code_smells` | 29 | 17 | −12 |

### O que B prova

1. **`sonar.test.inclusions` sozinho reclassifica** — sem `sonar.tests`, sem
   `sonar.exclusions`. A forma da MR !308 vale aqui. O fallback previsto no design
   (mover 13 arquivos para `tests/`) **não foi necessário**.
2. **D1 do design está confirmado**: as 13 issues e os 11 hotspots de arquivo de teste
   sumiram porque as regras são `scope=MAIN`. Sobraram exatamente os 17 achados de
   produção (11 HIGH + 3 MEDIUM + 2 LOW + 1 hotspot) previstos no inventário.
3. **A projeção de cobertura estava certa a 0,2 ponto**: previsto ~82,6% pela fórmula
   `(220+151)/(263+186)`, medido **82,8%**. Confirma que `coverage` conta linhas **+
   condições** — o `line_coverage` de 83,8% é outro número e não serve para estimar folga.
4. **3 das 7 condições do gate fecharam sem tocar em código de produção**: `coverage`,
   `duplicated_lines_density` e `software_quality_security_rating`.

### O que sobrou para as correções de código (camada 3)

| Condição | Estado em B | Quem resolve |
| --- | --- | --- |
| `software_quality_high_issues` | 11 | T6 (app.ts ×7), T7 (error-handler ×3), T8 (correlation-id ×1) |
| `software_quality_medium_issues` | 3 | T9 (S7773), T10 (S3358), T13 (S7785) |
| `software_quality_reliability_rating` | C | T9 — o `NaN` de `upload.route.ts` é a única issue `RELIABILITY:MEDIUM` |
| `security_hotspots_reviewed` | 1 hotspot em aberto | T11 (S5852 em `auth.helpers.ts:94`) |

---

## Verificação colateral — T16 (subida do `vite` 6.4.2 → 7.3.3)

A ressincronização do `pnpm-lock.yaml` alterou a chave de resolução do
`@vitest/coverage-v8@4.1.5(vitest@4.1.5)`. Medido A/B na suíte do `apps/web`:

| Lockfile | Arquivos | Testes |
| --- | --- | --- |
| **Original** (checkout principal, `develop` @ `d624a7eb`) | 17 falhando / 235 | **122 falhando** / 2510 |
| **Ressincronizado** (este worktree) | 13 falhando / 235 | **21 falhando** / 2510 |

**Sem regressão — 101 falhas a MENOS.** A suíte do `web` já estava vermelha em `develop`
por causas anteriores a esta spec; a ressincronização melhora o quadro em vez de piorá-lo.
As 21 falhas remanescentes são pré-existentes e estão fora do escopo desta spec.

---

## C — após as correções de produção (2026-08-04)

Suíte: **131 testes / 14 arquivos, 0 falhas** (127 + 1 de T11 + 3 de T12).
Cobertura de linha: **85,4% (234/274)**, acima dos 83,65% de B por causa dos testes novos.

| Métrica | A | B | **C** |
| --- | --- | --- | --- |
| `ncloc` | 1918 | 772 | 785 |
| `coverage` | 0.0 | 82.8 | **84.9** |
| `line_coverage` | 0.0 | 83.8 | 85.4 |
| `duplicated_lines_density` | 8.4 | 0.0 | **0.0** |
| `security_hotspots` | 12 | 1 | **0** |
| `software_quality_high_issues` | 12 | 11 | **0** |
| `software_quality_medium_issues` | 4 | 3 | **0** |
| `software_quality_low_issues` | 12 | 2 | **0** |
| `software_quality_security_rating` | 5.0 (E) | 1.0 (A) | **1.0 (A)** |
| `software_quality_reliability_rating` | 3.0 (C) | 3.0 (C) | **1.0 (A)** |
| `software_quality_maintainability_rating` | 1.0 (A) | 1.0 (A) | **1.0 (A)** |
| `vulnerabilities` | 1 | 0 | **0** |
| `code_smells` | 29 | 17 | **2** |

### Protocolo V1 — cada regra confirmada silenciada, não presumida

`api/issues/search` com `resolved=false` retorna **2 issues**, e nenhuma delas é das que
esta spec atacou:

```
typescript:S1135   MAINTAINABILITY:INFO   auth.helpers.ts:5
typescript:S1135   MAINTAINABILITY:INFO   auth.helpers.ts:156
```

São os 2 TODOs do bypass multi-tenant, **declarados fora de escopo na spec** (trabalho de
produto, não dívida de qualidade).

| Regra | Onde estava | Confirmação |
| --- | --- | --- |
| `typescript:S3735` ×11 | `app.ts`, `error-handler.ts`, `correlation-id.ts` | ausente de `issues/search` ✅ |
| `typescript:S7773` | `upload.route.ts:32` | ausente ✅ |
| `typescript:S3358` | `secret-loader.ts:35` | ausente ✅ |
| `typescript:S7785` | `server.ts:42` | ausente ✅ |
| `typescript:S4325` | `server.ts:31` | ausente ✅ |
| `typescript:S5852` | `auth.helpers.ts:94` | `hotspots/search?status=TO_REVIEW` → **total: 0** ✅ |

Isto importa porque na MR !308 do api-app duas correções que *citavam a regra no comentário*
continuavam disparando. Nenhum destes está marcado como resolvido por leitura de código.

### Projeção sobre as 13 condições do gate remoto (`Sonar way (legacy)`)

⚠️ O gate **local** que apareceu no `project_status` é o `Sonar way` moderno (3 condições
de *new code*) — **não** é o gate do sonarlab e o veredito dele não vale aqui. É por isso
que o alvo do harness tem `gate: null`. A tabela abaixo projeta C sobre as condições reais:

| Condição | Limite | C | |
| --- | --- | --- | --- |
| `coverage` | ≥80 | 84.9 | ✅ |
| `duplicated_lines_density` | ≤3 | 0.0 | ✅ |
| `security_hotspots_reviewed` | =100 | **métrica ausente** (0 hotspots) | ✅ |
| `software_quality_high_issues` | 0 | 0 | ✅ |
| `software_quality_medium_issues` | 0 | 0 | ✅ |
| `software_quality_reliability_rating` | A | 1.0 | ✅ |
| `software_quality_security_rating` | A | 1.0 | ✅ |
| `software_quality_maintainability_rating` | A | 1.0 | ✅ |
| `new_reliability_rating` | A | 1.0 | ✅ |
| `new_security_rating` | A | 1.0 | ✅ |
| `new_maintainability_rating` | A | 1.0 | ✅ |
| `new_software_quality_high_issues` | 0 | 0 | ✅ |
| `new_software_quality_medium_issues` | 0 | 0 | ✅ |

**As 7 condições que estavam em ERROR fecham, e as 6 que já estavam OK continuam OK** —
inclusive as 5 de *new code*, que o design listou como risco em aberto (o marco
`PREVIOUS_VERSION` poderia fazer o refactor contar como código novo). Contou, e passou.

⚠️ **`security_hotspots_reviewed` passa por AUSÊNCIA de métrica**, não por revisão: com
`security_hotspots=0` ela some da resposta de `/api/measures/component` e a condição sai do
gate. É resultado válido — o hotspot foi corrigido em código, não silenciado — mas ler o
veredito como "revisamos 12 hotspots" seria errado.

⚠️ **Ponto de atenção sem impacto hoje**: `new_coverage` está em **77,1%**. O gate remoto
**não tem** condição de `new_coverage` (só as 5 de rating/issues acima), então não bloqueia.
Se algum dia o gate for alinhado ao `Sonar way` moderno, esta métrica passa a reprovar.
