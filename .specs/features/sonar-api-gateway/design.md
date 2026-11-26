# Sonar do `api-gateway` — Design

**Spec**: [`spec.md`](./spec.md) · **Evidências**: [`inventario.md`](./inventario.md)
**Status**: Draft

---

## O que a pesquisa desta fase mudou em relação à spec

A spec deixou duas questões abertas de propósito, para não fabricar resposta. As duas foram **medidas** e agora estão fechadas — e as respostas simplificam bastante o trabalho.

### D1 — `sonar.tests` remove as issues de teste? **Sim, todas as 13.** (medido)

Consultei o `scope` de cada regra na **própria instância** que roda o gate (`api/rules/show`):

| Regra | scope | Regra | scope |
| --- | --- | --- | --- |
| `S3735` "void" | **MAIN** | `S4325` cast redundante | **MAIN** |
| `S6437` credencial hard-coded | **MAIN** | `S6551` stringificação | **MAIN** |
| `S5332` clear-text protocol | **MAIN** | `S3358` ternário aninhado | **MAIN** |
| `S5852` regex lenta | **MAIN** | `S7785` top-level await | **MAIN** |
| `S7721` função no escopo | **MAIN** | `S7773` `Number.NaN` | **MAIN** |
| `S7781` `replaceAll` | **MAIN** | `S1135` TODO | **MAIN** |

**As 12 regras que produzem os 30 achados e os 12 hotspots são `scope=MAIN`.** Um arquivo indexado como teste não é avaliado por regra `MAIN`. Logo, declarar `sonar.tests` não é só uma correção de cobertura/duplicação — ele **apaga os 13 achados e os 11 hotspots de arquivos de teste**, incluindo o `S6437` BLOCKER que sozinho segura o `security_rating` em E.

Isso elimina a ramificação "medir e então decidir se precisa de supressão" que a spec previa (SGW-19/SGW-20). **Nenhuma supressão via `sonar.issue.ignore.multicriteria` é necessária** — a chave não vai existir neste `.properties`.

### D2 — Remover o `void` quebra o lint? **Não.** (provado empiricamente)

`packages/eslint-config/index.js` usa `tseslint.configs.recommended` — **não** `recommendedTypeChecked`. `@typescript-eslint/no-floating-promises` é regra type-aware e não está habilitada.

Prova direta: removi o `void` de `src/plugins/correlation-id.ts:29`, rodei `eslint` naquele arquivo → **exit 0, zero achados**. Arquivo revertido, working tree limpa.

As 11 ocorrências de `S3735` em produção viram **remoção mecânica do prefixo `void`**. O risco que a spec levantou (SGW-22) não se materializou; o critério de lint verde continua valendo como *gate*, não como obstáculo de desenho.

### D3 — Marcar o hotspot como *Safe* é opção? **Não.** (medido)

`api/hotspots/show` devolve `canChangeStatus: false`, e `api/users/current` mostra o token com apenas `{'global': ['provisioning', 'scan']}`. Não há permissão de *Administer Security Hotspots*.

**Consequência: a correção do `S5852` tem que ser em código.** Não existe caminho de "revisar e marcar" com as credenciais disponíveis.

### D4 — Qual regex exatamente o `S5852` aponta?

`textRange` do hotspot: linha 94, offsets **60–66**. Mapeando na linha:

```ts
  const prefix = '/' + basePath.replace(/^\/+/, '').replace(/\/+$/, '');
//                                                          ^^^^^^ offsets 60-66
```

É o **`/\/+$/`** — o trim de barras finais. O `/^\/+/` (barras iniciais) não é apontado: ancorado no início, ele não backtrack. O `/\/+$/` não tem âncora de início, então o motor tenta cada posição da string — O(n²) numa string só de barras.

---

## Arquitetura da solução — quatro camadas

Nenhuma camada sozinha deixa o gate verde. A ordem importa: as camadas 1–3 são verificáveis **localmente**; só a camada 4 exige `homolog`.

```mermaid
graph TD
    L0["Camada 0 — Destravar o install<br/>pnpm-lock.yaml ressincronizado"]
    L1["Camada 1 — Harness local<br/>alvo api-gateway no sonar:scan"]
    L2["Camada 2 — Escopo do scanner<br/>sonar-project.properties"]
    L3["Camada 3 — Código de produção<br/>15 achados + 1 hotspot"]
    L4["Camada 4 — CI<br/>apps/api-gateway/buildspec.yml"]

    L0 --> L4
    L1 --> L2
    L1 --> L3
    L2 --> L4
    L3 --> L4
    L4 --> GATE["homolog → pipeline API-GATEWAY<br/>análise publicada + deploy"]

    style L0 fill:#c62828,color:#fff
    style L1 fill:#1565c0,color:#fff
    style L2 fill:#1565c0,color:#fff
    style L3 fill:#1565c0,color:#fff
    style L4 fill:#2e7d32,color:#fff
```

> A camada 1 (harness) não é acessório: sem ela, cada hipótese das camadas 2 e 3 custaria um merge em `homolog`, porque **os pipelines disparam de `homolog`, não de `develop`**.

---

## Projeção condição a condição

Derivada de D1 (scope=MAIN de todas as regras) + da cobertura medida (83,65% de linha). Cada célula diz o que **aquela** camada entrega.

| Condição do gate | Hoje | +C2 (escopo + lcov) | +C3 (fixes de produção) |
| --- | --- | --- | --- |
| `coverage` (≥80) | 0,0 ❌ | **~82,6** ✅ (margem fina) | ✅ |
| `duplicated_lines_density` (≤3) | 8,4 ❌ | **~0** ✅ | ✅ |
| `software_quality_security_rating` (A) | **E** ❌ | **A** ✅ | ✅ |
| `software_quality_high_issues` (0) | 12 ❌ | 11 ❌ | **0** ✅ |
| `software_quality_medium_issues` (0) | 4 ❌ | 3 ❌ | **0** ✅ |
| `software_quality_reliability_rating` (A) | **C** ❌ | C ❌ | **A** ✅ |
| `security_hotspots_reviewed` (100) | 0,0 ❌ | 0,0 ❌ (resta 1) | **ausente** ✅ |

**A camada 2 resolve 3 das 7 condições sem tocar em uma linha de lógica de produção.** A camada 3 resolve as 4 restantes com 15 edições mecânicas mais uma reescrita de 6 linhas.

⚠️ **As camadas 1 e 2 não são separáveis para efeito de gate.** Se o `buildspec.yml` for a `homolog` **sem** o `.properties`, os `*.spec.ts` continuam indexados como fonte: eles não têm entrada no lcov, entram como 0% e a cobertura publicada continua reprovando — só que agora com um número intermediário que parece progresso. O `.properties` e o `buildspec.yml` viajam na mesma MR.

⚠️ **`security_hotspots_reviewed` fica ✅ por ausência de métrica**, não por revisão: zerando os hotspots, a métrica some das medidas e a condição desaparece do gate. É resultado válido e já observado neste repo, mas precisa ser lido como tal no veredito final — não como "revisamos 12 hotspots".

⚠️ **O `coverage` do Sonar NÃO é cobertura de linha.** É `(linhas cobertas + condições cobertas) / (linhas + condições)`. Com os números medidos do gateway — 220/263 linhas e 151/186 branches — a projeção é `(220+151)/(263+186) = 371/449 ≈ **82,6%**`, não os 83,65% do relatório de linha do v8. **A margem sobre o limite de 80 é de ~2,6 pontos, não 3,65.** Estimar por `line_coverage` superestima a folga; foi assim que a spec do api-app subestimou o esforço em ~3×.

---

## Code Reuse Analysis

Nada aqui é padrão novo. Os quatro artefatos têm precedente **funcionando** neste mesmo monorepo, na mesma instância de SonarQube.

| Componente | Precedente a copiar | O que reusar |
| --- | --- | --- |
| `apps/api-gateway/buildspec.yml` | `apps/api-personas-sinteticas-quali/buildspec.yml` | Estrutura de fases, `env.secrets-manager: sonar/auth`, pin `sonar-scanner@3.1.0`, guarda `command -v sonar-scanner`, comentário `⛔` sobre `qualitygate.wait`, bloco `artifacts` |
| idem — parte Docker | Buildspec inline do build **#31** (`SUCCEEDED`, 28/07) | `docker build -f apps/api-gateway/Dockerfile … .` a partir da raiz, `docker push`, `imagedefinitions.json` com `$CONTAINER_SERVICE`/`$REPO`/`$IMAGE` |
| `apps/api-gateway/sonar-project.properties` | `apps/api-ai-squad/sonar-project.properties` | `sonar.sources`/`sonar.tests`/`sonar.sourceEncoding` |
| idem — parte JS | `apps/web/sonar-project.properties` | `sonar.javascript.lcov.reportPaths`, `sonar.coverage.exclusions` |
| Alvo `api-gateway` no harness | Entrada `api-personas` em `scripts/dev/sonar-local.mjs` + serviço `sonar-scanner-personas` no `docker-compose.yml` | Formato de `TARGETS`, serviço próprio com volume explícito, `sonar-scanner-cache` compartilhado, campo `knownFailures` |
| Guarda de CI | `scripts/dev/sonar-buildspec-check.mjs` | Já existe; passa a cobrir mais um app |

### Pontos de integração

| Sistema | Como conecta |
| --- | --- |
| CodeBuild `API-GATEWAY` | `source.buildspec` **já aponta** para `apps/api-gateway/buildspec.yml`. Nada a pedir à infra — o arquivo chega pelo repo. |
| Secret Manager `sonar/auth` | `SONAR_TOKEN`/`SONAR_URL` via `env.secrets-manager`. O projeto tem `environmentVariables: []`. |
| SonarQube local (compose) | Mesma imagem `sonarqube:26.2.0.119303-community` do sonarlab — paridade de versão é o que torna o A/B local confiável. |
| `pnpm-lock.yaml` (raiz) | Ressincronizar conserta o `docker build` do gateway **e** do api-app (mesma flag `--frozen-lockfile`). |

---

## Componentes

### 1. `apps/api-gateway/buildspec.yml` (novo)

- **Propósito**: devolver o ciclo Build→deploy do gateway e voltar a publicar análise no Sonar.
- **Requisitos**: SGW-01..07, SGW-11
- **Interface** (ordem das fases é o contrato):

| Fase | O que faz | Por quê |
| --- | --- | --- |
| `install` | `runtime-versions: nodejs: '24'`; `npm install -g sonar-scanner@3.1.0`; `corepack`/`pnpm` | Pin obrigatório: sem ele o binário pode sair com outro nome → `exit 127` longe da causa |
| `pre_build` | `pnpm install` na raiz; `pnpm --filter api-gateway run test:coverage` | A suíte roda **antes** do scanner. Falha de teste **derruba** o build (SGW-04) |
| `pre_build` | guarda `command -v sonar-scanner \|\| echo "AVISO…"` | Torna legível o `exit 127` do pin quebrado |
| `pre_build` | `cd apps/api-gateway && sonar-scanner -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.scm.disabled=true` | Todo o resto vem do `.properties` versionado ao lado. **Sem** `-Dsonar.qualitygate.wait` |
| `pre_build` | login no ECR | Igual ao build #31 |
| `build` | `docker build -f apps/api-gateway/Dockerfile -t …/$REPO:$IMAGE .` a partir da **raiz** | Preserva o que funcionou no #31 |
| `post_build` | `docker push` + `imagedefinitions.json` | idem |

- **Dependências**: camada 0 (lockfile) — sem ela a fase `build` morre no `pnpm install --frozen-lockfile` do Dockerfile.
- **Armadilha versionada em comentário**: os caminhos são relativos a `CODEBUILD_SRC_DIR` (raiz do monorepo), **não** à pasta do serviço, mesmo com o arquivo morando dentro dela. Daí o `cd` explícito.

### 2. `apps/api-gateway/sonar-project.properties` (novo)

- **Propósito**: fazer o Sonar medir o gateway pelo código que vai para produção.
- **Requisitos**: SGW-15..20
- **Conteúdo pretendido**:

```properties
sonar.projectKey=Aira-Plataform-Dev-Api-Gateway
sonar.projectName=Aira-Plataform-Dev-Api-Gateway
sonar.sources=src
sonar.test.inclusions=src/**/*.spec.ts
sonar.javascript.lcov.reportPaths=coverage/lcov.info
sonar.typescript.tsconfigPath=tsconfig.json
sonar.sourceEncoding=UTF-8
```

- **`sonar.test.inclusions` sozinho, sem `sonar.tests` nem `sonar.exclusions`** — e isso é **medido**, não deduzido. A MR !308 (`fix/sonar-api-app-gate`) aplicou exatamente essa forma no `api-app`, cujos testes também moram dentro de `src`, e o efeito na **mesma instância** foi: hotspots **5→1**, issues MEDIUM+ **36→1**, `ncloc` **21.465→11.385**. O `apps/web` usa a mesma forma.
  > ↩︎ Correção de rota: a primeira versão deste design propunha `sonar.sources=src` + `sonar.tests=src` + `sonar.exclusions=src/**/*.spec.ts`, e carregava um risco de "arquivo indexado duas vezes" com fallback de mover 13 arquivos de teste para `tests/`. O padrão do api-app é mais simples e já provado aqui — o risco e o fallback saem do desenho.
- **`sonar.issue.ignore.multicriteria` NÃO é declarado** (D1 tornou desnecessário). Se algum dia for, tem que ser **uma única chave** com todos os índices — redeclarar desativa a anterior em silêncio.
- **`sonar.typescript.tsconfigPath`**: por paridade com o `api-app`. Registrado que lá ele **não** foi o que fechou o `S7785` — não contar com ele para isso.

### 3. Alvo `api-gateway` no harness local

- **Propósito**: provar cada mudança das camadas 2 e 3 antes de `homolog`.
- **Requisitos**: SGW-12..14
- **Localização**: entrada em `TARGETS` de `scripts/dev/sonar-local.mjs` + serviço `sonar-scanner-gateway` no `docker-compose.yml`.
- **Interface**:

```js
'api-gateway': {
  service: 'sonar-scanner-gateway',
  projectKey: 'Aira-Plataform-Dev-Api-Gateway',
  coverageFile: join(REPO_ROOT, 'apps', 'api-gateway', 'coverage', 'lcov.info'),
  coverageLabel: 'apps/api-gateway/coverage/lcov.info',
  coverageCmd: ['pnpm', ['--filter', 'api-gateway', 'run', 'test:coverage']],
  knownFailures: 'nenhuma — 127 passando / 13 arquivos',
  gate: null,
},
```

- **`gate: null`, seguindo `api-ai-squad` e `api-personas`**: o gate local espelhado só existe para o front. Aqui o veredito autoritativo é o do sonarlab; o local serve para medir **deltas** (`ncloc`, `coverage`, `duplicated_lines_density`, contagens de issue e hotspot).
- **Serviço no compose**: volume `./apps/api-gateway:/usr/src`, `sonar-scanner-cache` compartilhado, `profiles: [sonar-scan]`, `command: ["-Dsonar.scm.disabled=true"]` — cópia direta do `sonar-scanner-personas`. Serviço próprio em vez de volume parametrizado é decisão já tomada neste repo (default silencioso de caminho já quebrou serviço aqui).
- **`knownFailures` é assertivo de propósito**: a suíte do gateway está 127/127 verde. Suíte vermelha aqui é regressão real; não normalizar editando esse texto.

### 4. Correções em código de produção

15 achados + 1 hotspot. **Nenhum arquivo de teste é tocado** — D1 os retira da análise.

| # | Regra | Arquivo:linha | Mudança | Risco |
| --- | --- | --- | --- | --- |
| 4.1 | `S3735` ×11 | `app.ts` 129,151,166,182,197,211,225 · `errors/error-handler.ts` 29,37,45 · `plugins/correlation-id.ts` 29 | remover o prefixo `void` | **Nenhum** — provado em D2; `reply.*` devolve `FastifyReply`, o statement segue idêntico |
| 4.2 | `S7773` | `routes/documents/upload.route.ts:32` | `NaN` → `Number.NaN` | Baixo — arquivo a 85% de cobertura; **é a única issue `RELIABILITY:MEDIUM`, sozinha responde pelo rating C** |
| 4.3 | `S3358` | `config/secret-loader.ts:35` | ternário aninhado → statement | Médio — **a precedência `AWS_SECRET_ARN` > `AWS_SECRET_NAME` é comportamento**, coberta por `secret-loader.spec.ts` |
| 4.4 | `S7785` | `server.ts:42` | `start().catch(…)` → `try { await start() } catch { … }` | **Alto** — `server.ts` está a **0% de cobertura**. Ver mitigação abaixo |
| 4.5 | `S5852` | `plugins/auth.helpers.ts:94` | eliminar o `/\/+$/` | Médio — `stripBasePath` é o `rewriteUrl` do Fastify: erra aqui e **todo** o roteamento erra |
| 4.6 | `S4325` | `server.ts:31` | remover o cast redundante `as UpstreamUrlKey` | Baixo (P3) |

#### 4.4 — mitigação do `server.ts`

`server.ts` é o entrypoint do processo: 0% de cobertura e difícil de testar sem subir o processo. A mudança é de 4 linhas e mecânica, mas **o comportamento que não pode se perder é o `process.exit(1)` em falha de boot** — o crash-loop do ECS é o sinal de misconfig esperado, e engoli-lo transformaria falha de boot em container "saudável" sem gateway.

Forma pretendida (`"type": "module"`, então top-level await é válido):

```ts
try {
  await start();
} catch (err) {
  console.error(JSON.stringify({ level: 'fatal', service: 'api-gateway', err: String(err) }));
  process.exit(1);
}
```

Se a fase de Tasks julgar o risco desproporcional ao ganho (é **1** issue MEDIUM de 4), a alternativa honesta é **não mexer** e registrar por que — mas aí `software_quality_medium_issues` não chega a 0 e o gate não fecha. Não há terceira via: ou muda, ou o gate continua vermelho. Decisão fica para Tasks, com o trade-off explícito.

#### 4.5 — reescrita do `stripBasePath`

O `/\/+$/` some; a semântica **não** muda. Trim linear, sem regex:

```ts
let start = 0;
while (start < basePath.length && basePath[start] === '/') start++;
let end = basePath.length;
while (end > start && basePath[end - 1] === '/') end--;
const prefix = '/' + basePath.slice(start, end);
```

**Rejeitado**: `basePath.split('/').filter(Boolean).join('/')` — parece mais limpo, mas colapsa barras **internas** (`a//b` → `a/b`), o que o código de hoje não faz. Mudança de comportamento silenciosa num `rewriteUrl` é exatamente o tipo de erro que este serviço não pode absorver.

O contrato coberto pelos testes de `auth.helpers.spec.ts` tem que sobreviver intacto: base vazia é no-op; aceita barras nas pontas; casa segmento completo (`/api/x`, `/api?x`, `/api`) e **nunca** `/apixyz`.

### 5. `pnpm-lock.yaml` + `package.json` do gateway

- **Propósito**: desbloquear o `docker build` e declarar a dependência de cobertura.
- **Requisitos**: SGW-08..11
- **Mudanças**:
  1. `pnpm install` na raiz → ressincroniza o lockfile com `apps/api-app/package.json` (`@vitest/coverage-v8` ausente dos specifiers). Conserta o `docker build` do gateway **e** do api-app.
  2. `apps/api-gateway/package.json`: declarar `@vitest/coverage-v8` em `devDependencies`. Hoje a cobertura só roda por resolução transitiva (`auto-install-peers=true`, com `shamefully-hoist=false`) — dependência não declarada é bomba-relógio no CI.
  3. `apps/api-gateway/package.json`: script `"test:coverage": "vitest run --coverage"`, convenção que o harness espera.
  4. `vitest.config.ts`: fixar `coverage.include`/`coverage.exclude`/`reportsDirectory` no arquivo, em vez de depender de flags de linha de comando — o buildspec e o harness precisam produzir o **mesmo** lcov.
  5. `vitest.config.ts`: **`coverage.reportOnFailure: true`**. Medido no api-app: com a suíte vermelha, o vitest não gera lcov **parcial** — não gera lcov **nenhum**, e o scanner publica 0,0%. Sem essa flag, uma única regressão de teste faz a cobertura despencar para zero em vez de cair alguns pontos, e o diagnóstico aponta para o lugar errado. O `apps/web` já a tinha.
- **⚠️ Verificar antes de refazer**: a MR **!308** (`fix/sonar-api-app-gate`) **já ressincroniza o lockfile** — na branch dela o specifier existe (16 ocorrências × 15 em `develop`). Se !308 entrar primeiro, a camada 0 chega pronta e o trabalho aqui é **confirmar**, não repetir. `origin/develop` ainda estava em `d624a7eb` na conferência.
- **⚠️ Efeito colateral a verificar, não presumir**: a ressincronização sobe o `vite` de 6.4.2 para 7.3.3 na chave do vitest. Precisa de checagem contra os builds que dependem disso.
- **⚠️ Rejeitado**: trocar o `--frozen-lockfile` do `Dockerfile` do gateway por `--frozen-lockfile=false` (como o `apps/web` faz). Passaria o build resolvendo dependência **não travada** numa imagem de produção. O conserto é o lockfile.

---

## Estado do lint — um débito pré-existente que vira gate

`pnpm --filter api-gateway lint` **já está vermelho hoje**, antes de qualquer mudança desta spec:

```
src/config/env.ts:70:38  error  Empty block statement  no-empty   →  exit 1
```

A linha é `try { process.loadEnvFile(); } catch {}`.

**Consequência para os critérios de aceite**: "lint verde" não pode ser gate enquanto esse erro existir — ou ele entra no escopo, ou o gate passa a ser "lint sem **novos** achados, mantendo a baseline de 1 erro + 2 warnings". Recomendação: **corrigir** (é um `catch {}` que só precisa de um comentário ou de um `catch { /* .env é opcional */ }`), porque baseline de erro tolerado apodrece rápido. Decisão vai para Tasks.

---

## Protocolo de verificação — duas regras que vêm de erro caro

### V1 — Código endurecido ≠ regra parada

Lição registrada na MR !308 do api-app: dois achados foram dados por resolvidos porque o código tinha sido endurecido *citando a regra no comentário* — `requireTLS: true` para o `S5332`, guard `Number.isInteger` para o `S2077`. **Os dois continuavam disparando.** Só cede o que remove a causa que a regra **reconhece**, não a causa que o desenvolvedor julga ser o risco.

Consequência para esta spec: **nenhuma das 16 correções da camada 3 pode ser marcada como concluída por leitura de código.** Cada uma fecha quando uma análise no harness deixa de reportá-la. Isso vale especialmente para:

- **4.5 (`S5852`)** — trocar o regex por trim linear *parece* óbvio, mas se a regra ancorar em outra construção da linha, continua disparando.
- **4.4 (`S7785`)** — no api-app essa regra **não** cedeu ao `sonar.typescript.tsconfigPath` e foi para supressão, porque `main.ts` é CommonJS e top-level await não existe lá. Aqui o `api-gateway` é `"type": "module"`, então o caminho de correção real **existe** — mas isso é hipótese até a análise confirmar.

### V2 — Nunca apontar scan local para o sonarlab

O sonarlab é **Community Edition: não tem branches**. Uma análise publicada de máquina local **sobrescreve o veredito oficial** do projeto, e a assinatura disso é uma análise **sem `revision`** — foi exatamente o que fez o painel do api-app exibir 59,3% vindos da máquina de um desenvolvedor, não do pipeline, enquanto o CI estava morto havia dias.

Regras práticas:

- Medição local vai para o SonarQube do compose (`http://sonarqube:9000`), nunca para `$SONAR_URL` remoto.
- Se precisar de um A/B fora do alvo registrado, usar `-Dsonar.projectKey=probe-<algo>` — chave descartável, jamais a chave oficial.
- Ao interpretar o painel remoto, conferir se a análise tem `revision`. Sem ela, o número não veio do pipeline e não descreve o que está em `homolog`.

---

## Tech Decisions

| # | Decisão | Escolha | Racional |
| --- | --- | --- | --- |
| TD-1 | Como tirar teste da medição | **`sonar.test.inclusions` sozinho** | Todas as 12 regras são `scope=MAIN` (medido): reclassificar como teste apaga 13 issues + 11 hotspots. Forma já provada na MR !308 do api-app (`ncloc` 21.465→11.385) e no `apps/web`. `sonar.exclusions` puro mascararia achado futuro |
| TD-2 | Supressão via `multicriteria` | **Não usar** | TD-1 tornou desnecessária. Zero supressão é resultado melhor que supressão justificada |
| TD-3 | Onde vive a config do scanner | `sonar-project.properties` versionado, não `-D` no buildspec | Precedente de `web`/`ai-squad`/`personas`; e o harness local acha o arquivo sozinho, então local e CI medem igual |
| TD-4 | `qualitygate.wait` | **Ausente**, com comentário `⛔` | Causa registrada da falha do build #33: sai 1 em `pre_build` e derruba antes do `docker build`. Gate é sinal, não portão |
| TD-5 | Suíte falhando derruba o build? | **Sim** | Regressão de teste é falha de build. Distinto do gate do Sonar, que não derruba |
| TD-6 | Hotspot `S5852` | Corrigir em código | `canChangeStatus: false` e token só com `provisioning`+`scan` (medido): marcar como *Safe* não é alcançável |
| TD-7 | Forma da correção do `S5852` | Trim linear, sem regex | `split/filter/join` colapsaria barras internas — mudança silenciosa de comportamento num `rewriteUrl` |
| TD-8 | Correção do `S3735` | Remoção mecânica do `void` | `no-floating-promises` não está habilitada (config usa `recommended`, não `recommendedTypeChecked`) — provado com eslint em exit 0 |
| TD-9 | Lockfile dessincronizado | `pnpm install` + commit | Rejeitado afrouxar o `--frozen-lockfile` do Dockerfile: resolveria dependência não travada em produção |
| TD-10 | Gate local espelhado | `gate: null` | Segue `api-ai-squad`/`api-personas`. O veredito autoritativo é o do sonarlab; o local mede deltas |
| TD-11 | Ordem de entrega | `.properties` e `buildspec.yml` na **mesma** MR | Buildspec sem `.properties` publica cobertura intermediária que parece progresso e continua reprovando |
| TD-12 | Suíte vermelha e lcov | `coverage.reportOnFailure: true` | Medido no api-app: suíte vermelha não gera lcov **parcial**, gera **nenhum** → scanner publica 0,0%. Sem a flag, uma regressão vira "cobertura zerada" e o diagnóstico erra o alvo |
| TD-13 | Onde a medição local publica | SonarQube do compose, ou `projectKey=probe-*` | O sonarlab é Community (sem branch): scan local **sobrescreve o veredito oficial**. Ver V2 |

---

## Estratégia de erro e reversão

| Cenário | Tratamento | Impacto |
| --- | --- | --- |
| `sonar.test.inclusions` não reclassifica como esperado | Fallback: acrescentar `sonar.tests=src` + `sonar.exclusions=src/**/*.spec.ts`; se colidir por indexação dupla, mover testes para `apps/api-gateway/tests/` | Detectado na 1ª rodada do harness, antes de qualquer MR |
| Ressincronizar o lockfile quebra outro build | `git revert` do lockfile isolado; o resto da MR não depende dele para a **análise**, só para o `docker build` | Deploy segue travado, mas a análise sai |
| Cobertura publicada cai abaixo de 80 | Margem real é de **~2,6 pontos** (`coverage` conta linhas **+ condições**). `server.ts` e `upload.schema.ts` estão a 0% — são a folga a atacar se faltar | Medido no harness antes de `homolog` |
| Suíte vermelha no CI | `reportOnFailure: true` (TD-12) evita 0,0%; e a suíte vermelha derruba o build (TD-5) antes de publicar | Falha explícita, não cobertura falsa |
| Reescrita do `stripBasePath` regride roteamento | `auth.helpers.spec.ts` cobre o contrato; `personas-prefix`/`squad-prefix` cobrem ponta a ponta com upstream real | Suíte vermelha barra o build (TD-5) |
| Build #N falha por buildspec malformado | `pnpm sonar:check-buildspec` + o inline do #33 preservado no `inventario.md` como rollback | Recuperável sem arqueologia de log |

---

## Riscos abertos que o Design não fecha

1. **`new_code = PREVIOUS_VERSION`, marco em 30/07.** A primeira análise nova vai tratar tudo o que mudou como código novo, e as **5 condições de *new code* que hoje estão OK** podem acordar. Não dá para prever antes de rodar: entra como verificação obrigatória pós-primeira-análise, não como suposição.
2. **A margem de cobertura é de ~2,6 pontos** (projeção `(220+151)/(263+186) ≈ 82,6%`), e o Sonar conta com critério próprio. O número publicado não vai bater com os 83,65% de linha do v8 — e a folga é menor do que o relatório de linha sugere.
3. **`server.ts` a 0% de cobertura** (risco 4.4) — a única mudança desta spec sem rede de proteção de teste.
4. **A integração do Sonar no CodeBuild é drift de CloudFormation.** Um redeploy da stack de infra pode reverter `source.buildspec` para inline e apagar tudo isso. Está fora do alcance desta spec, mas é o que faria o trabalho evaporar sem aviso.
