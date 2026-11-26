# Cobertura de testes — API App

> **Projeto Sonar:** `Aira-Plataform-Dev-Api-App` · https://sonarlab.mjv.com.br
> **Contexto:** o quality gate `Sonar way (legacy)` reprovava em `coverage` e `new_coverage`
> (ambos `0,0%`, limite ≥ 80%). Este documento registra por que era 0%, o que foi cabeado e o
> estado atual.

---

## O problema: 0,0% não era falta de teste

O gate mostrava `coverage = 0,0%` **com 709 testes unitários passando**. A causa não era ausência de
teste — era **cobertura não-cabeada**: o scanner nunca recebia um `lcov`. Diagnóstico no `apps/api-app`:

- `@vitest/coverage-v8` **não instalado**
- sem seção `coverage` no `vitest.config.ts`
- sem script `test:coverage`
- sem arquivo `coverage/lcov.info`
- o `sonnar-project.properties` **já apontava** `sonar.javascript.lcov.reportPaths=coverage/lcov.info` —
  só faltava gerar o arquivo

Sem `lcov`, o Sonar publica `0,0%` em silêncio — um falso negativo que derrubava 2 das 4 condições do
gate.

---

## O que foi cabeado

### 1. Dependência
```
pnpm --filter api-app add -D @vitest/coverage-v8@^4.1.4   # casa com vitest 4.x
```

### 2. `vitest.config.ts` — cobertura da suíte unitária
Bloco `coverage` alinhado ao que o Sonar analisa (`sonar.sources=src`, inclusions `src/**/*.ts`,
exclusions dos specs/tests), pra o denominador bater com o conjunto medido no painel:
```ts
coverage: {
  provider: 'v8',
  reporter: ['text', 'lcov'],
  reportsDirectory: 'coverage',
  include: ['src/**/*.ts'],
  exclude: ['src/**/*.spec.ts', 'src/**/*.test.ts', 'src/**/*.e2e-spec.ts'],
}
```

### 3. `vitest.coverage.config.ts` — cobertura AGREGADA (unit + integração + e2e)
Roda as três suítes num único `vitest run` via `projects` e mescla tudo num só `lcov`. Sem isto, os
controllers/gateways/guards exercitados só por integração/e2e apareceriam como 0% e afundariam o
número. `extends` preserva cada config e só acrescenta um `name` único (senão o Vitest recusa por
nome duplicado herdado do `package.json`):
```ts
projects: [
  { extends: './vitest.config.ts',             test: { name: 'unit' } },
  { extends: './vitest.integration.config.ts',  test: { name: 'integration' } },
  { extends: './vitest.e2e.config.ts',          test: { name: 'e2e' } },
],
```

### 4. Scripts (`package.json`)
```jsonc
"test:coverage":      "vitest run --coverage --config vitest.coverage.config.ts", // agregado
"test:coverage:unit": "vitest run --coverage",                                     // só unit, confiável
```

---

## Estado atual

### Unit (confiável — usar no CI hoje)
`pnpm --filter api-app test:coverage:unit`

| Métrica | Valor |
| --- | --- |
| Test Files | 117 passed |
| Tests | **709 passed / 0 falha** |
| Lines | **62,39%** (1744/2795) |
| Statements | 62,02% |
| Branches | 52,43% |
| Functions | 63,69% |

`coverage/lcov.info` gerado com 317 arquivos, paths relativos `src/...` (compatíveis com o
`sonar.javascript.lcov.reportPaths`).

### Agregado (bloqueado por testes pré-existentes quebrados)
`pnpm --filter api-app test:coverage` roda os 3 projetos (provado: 817 testes num único run), mas
**60 falham** por dois motivos **pré-existentes, sem relação com cobertura**:

1. **Integração (16 falhas) — causa única e mecânica.** 5 specs + `test/integration/setup.ts` usam
   `new PrismaClient({ datasources: { db: { url } } })`, opção **removida no Prisma 7.8**. O padrão
   correto (já usado em `tenant-tools-cascade.spec.ts` e `internal-users.spec.ts`):
   ```ts
   import { PrismaPg } from '@prisma/adapter-pg';
   const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
   prisma = new PrismaClient({ adapter });
   ```
   Sites a corrigir: `email-messages.spec.ts:16`, `email-scenarios.spec.ts:13`,
   `feature-flags.spec.ts:25`, `internal-members.spec.ts:24`, `setup.ts:39` (+ conferir demais).

2. **e2e (~44 falhas) — mais profundo.** RBAC devolvendo 401 onde espera 200 (setup de
   auth/roles/env do e2e), possivelmente somado ao mesmo Prisma. Não é one-liner.

**Pré-requisito de ambiente para integração/e2e:** Postgres de teste no ar e base migrada:
```
DATABASE_URL=postgresql://aira:aira@localhost:5432/aira_app_test pnpm --filter api-app prisma migrate deploy
```

---

## Resultado do scan publicado (2026-08-04)

Scan rodado via Docker (`sonarsource/sonar-scanner-cli`) contra o sonarlab, já com o `lcov` unit.
Antes × depois no dashboard:

| Métrica | Antes | Depois |
| --- | --- | --- |
| `coverage` (Overall) | 0,0% (falso) | **59,3%** |
| `new_coverage` | 0,0% (falso) | **55,4%** |
| `line_coverage` | — | 62,6% |
| `alert_status` | ERROR | ERROR (ainda) |

As condições de cobertura saíram do falso `0,0%` para o número real, mas **continuam reprovando** por
estarem abaixo de 80% (faltam ~20,7 pp no Overall / ~24,6 pp no New). O caminho pra fechar o gap é a
cobertura agregada (destravar integração/e2e), não mais teste unitário isolado.

> ⚠️ Este scan foi publicado da máquina local (working tree do branch `feat/sonarqube_api_app`).
> Em edição Community isso sobrescreve a análise oficial até o próximo scan do CI a partir de `homolog`.

## Efeito no quality gate

- `coverage`/`new_coverage` deixam de publicar o falso `0,0%` e passam a refletir o número real.
- Com **só unit (62%)**, `coverage` (Overall) **ainda reprova** (< 80%). `new_coverage` passa a ser
  medido (só as linhas novas precisam de ≥ 80% — mais alcançável).
- **Maior alavanca pros 80%:** destravar a integração (fix mecânico do Prisma acima) faz a cobertura
  dos controllers/gateways/guards — hoje 0% no unit — passar a contar.

> Cobrir os 80% e cabear o lcov **não** fecha o gate sozinho: continuam pendentes
> `security_hotspots_reviewed` (4 hotspots, classificação bloqueada por permissão) e
> `software_quality_medium_issues` (o S7785 do `main.ts`, insatisfazível sob CommonJS). Ver
> `SECURITY_HOTSPOTS_API_APP.md`.

---

## Como o scanner consome o lcov

O `sonnar-project.properties` já traz `sonar.javascript.lcov.reportPaths=coverage/lcov.info`. O
pipeline precisa **gerar a cobertura ANTES** de chamar o `sonar-scanner`:
```bash
pnpm --filter api-app test:coverage:unit   # ou test:coverage quando as suítes estiverem verdes
# ...depois o sonar-scanner
```

> ⚠️ **Edição Community:** o sonarlab não suporta branches — o projeto tem uma única análise. Um scan
> publicado de uma máquina local **sobrescreve** a análise oficial até o próximo scan do CI.
