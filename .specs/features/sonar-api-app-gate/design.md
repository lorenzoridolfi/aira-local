# Design — gate do Sonar do `api-app`

**Spec:** [`spec.md`](./spec.md) · **Inventário:** [`inventario.md`](./inventario.md)
**Status:** Draft — aguardando aprovação

---

## O que foi medido nesta fase (nada aqui é hipótese)

Tudo abaixo foi executado na worktree `Plataform-sonar-api-app`, sobre `origin/develop@7b1e2e0b`,
com Node 24.15.0 e o Postgres local (`aira-postgres`, `pgvector/pgvector:pg16`) no ar.

| Medição                          | Resultado                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | **FALHA** — `ERR_PNPM_OUTDATED_LOCKFILE`                                              |
| `pnpm test:coverage:unit`        | 117 arquivos, **709 testes verdes**, **62,39% de linhas** (1744/2795)                 |
| `pnpm test:integration`          | 9 arquivos → **7 falhando**; 16 testes falham, 12 passam, **25 skipped**              |
| `pnpm test:e2e`                  | 9 arquivos → **9 falhando**; **44 testes falham**, 11 passam                          |
| `pnpm test:coverage` (agregado)  | 135 arquivos, 817 testes, **60 falhas** — e **nenhum `coverage/lcov.info` é escrito** |

### ⭐ Descoberta 1 — o lockfile de `develop` está quebrado

`@vitest/coverage-v8@^4.1.4` entrou no `apps/api-app/package.json` **sem o `pnpm-lock.yaml`
correspondente**. Como `--frozen-lockfile` é o **default em ambiente de CI**, qualquer pipeline que
rode `pnpm install` sem `--frozen-lockfile=false` morre na instalação — antes de qualquer teste ou
scanner. O `apps/web/buildspec.yml` escapa disso porque escreve `--frozen-lockfile=false` explícito.

### ⭐ Descoberta 2 — as 44 falhas de e2e têm **uma** causa, e não é bug de produção

Todas são `401` onde se espera `403` ou `200`. A origem é o `GatewayContextGuard`
(`src/common/guards/gateway-context.guard.ts:53`), registrado como `APP_GUARD` global:

```ts
const gatewayToken = req.headers['x-gateway-token'];
if (!gatewayToken || gatewayToken !== env.GATEWAY_APP_TOKEN) {
  throw new UnauthorizedException('Origem não confiável');
}
```

É uma **prova de origem** legítima — o serviço só aceita requisição que passou pelo `api-gateway`.
Os testes foram escritos antes dessa proteção e mandam só `x-tenant-id` + `x-app-roles`:
**zero arquivos em `test/` enviam `x-gateway-token`**. `env.GATEWAY_APP_TOKEN` tem default
(`'dev-gateway-app-token-change-me'`, `src/config/env.ts:39`), então nem `.env.test` precisa mudar —
basta o header. **A suíte está desatualizada em relação a um endurecimento de segurança; o produto
está certo.**

O mesmo 401 atinge a integração: 8 dos 9 arquivos de `test/integration` batem em rota HTTP.

### ⭐ Descoberta 3 — as 16 falhas de integração são o Prisma 7.8

`new PrismaClient({ datasources: { db: { url } } })` → `PrismaClientConstructorValidationError:
Unknown property datasources`. Opção removida na 7.8. Sites exatos:

`test/integration/setup.ts`, `admin/feature-flags.spec.ts`, `admin/internal-members.spec.ts`,
`email-templates/email-messages.spec.ts`, `email-templates/email-scenarios.spec.ts`.

O padrão correto já está em uso no próprio repo (`admin/tenant-tools-cascade.spec.ts`,
`users/internal-users.spec.ts`): adapter `PrismaPg`.

### ⭐ Descoberta 4 — suíte vermelha ⇒ **nenhum** lcov, não "lcov parcial"

Depois de `pnpm test:coverage` com 60 falhas, `coverage/lcov.info` **não existe** (o diretório é
limpo no começo do run). Consequência direta no CI: se o buildspec chamar o agregado antes das
suítes estarem verdes, o scanner não acha relatório e o painel volta a publicar **0,0%** — o mesmo
falso negativo que Lucas acabou de eliminar. Isto **decide a ordem das fases** desta spec.

---

## Decisões de design

### D1 — Ordem: destravar a suíte **antes** de tocar no CI

O caminho ingênuo (consertar o CI primeiro, para "ver o número no painel") produz um build que roda
o agregado vermelho, não gera lcov e **publica 0,0%** — pior que o estado atual. A fase 1 fecha as
duas causas mecânicas (D2, D3); só então o buildspec passa a chamar o agregado.

### D2 — `x-gateway-token` entra por **helper compartilhado**, não spec a spec

Um único ponto (`test/support/gateway-headers.ts`, exportando o header e um `withGateway(req)`)
evita 17 arquivos repetindo o literal e evita que o próximo spec nasça já quebrado. O valor vem de
`env.GATEWAY_APP_TOKEN` (default de dev), nunca hard-coded no spec.

> ⚠️ **O que NÃO fazer:** afrouxar o guard, torná-lo condicional a `NODE_ENV === 'test'` ou dar
> `@Public` às rotas para a suíte passar. Isso apaga a proteção que motivou o guard. A suíte se
> adapta ao produto, não o contrário.

### D3 — Integração migra para o adapter `PrismaPg`, copiando o padrão que já existe

Nada é inventado: `tenant-tools-cascade.spec.ts` e `internal-users.spec.ts` já rodam assim. O
`setup.ts` é o primeiro site, porque os specs dependem dele.

### D4 — Cobertura do CI: agregado com Postgres em container no próprio build

O CodeBuild `API-APP` tem `privilegedMode: true` (já roda `docker build`), 60 min de timeout e está
na VPC. Dá para subir `docker run -d pgvector/pgvector:pg16` no `pre_build`, apontar
`DATABASE_URL` para ele e rodar o agregado — o `globalSetup` do e2e já executa
`prisma migrate deploy` sozinho. A imagem precisa ser a do **pgvector**, não `postgres:16`, porque o
schema usa a extensão.

**Fallback explícito, nunca silencioso:** se o Postgres não subir, o buildspec cai para
`test:coverage:unit` **imprimindo o motivo**, e a análise segue com ~62% em vez de morrer. O que não
pode acontecer é publicar 0,0% ou um número menor com cara de agregado — é o `edge case` registrado
na spec.

### D5 — Configuração do scanner sai da linha de comando para `sonar-project.properties`

Espelha `apps/web/sonar-project.properties`, que é o precedente mais próximo (TS + pnpm + lcov). Na
linha de comando ficam **apenas** `sonar.host.url` e `sonar.token`, que vêm do Secrets Manager
(`sonar/auth`). O scanner roda com working directory em `apps/api-app`, então os caminhos do
`.properties` são relativos a essa pasta.

### D6 — `S7785`: medir antes de suprimir

Ordem obrigatória: (1) rodar o scan passando `sonar.typescript.tsconfigPath` e **ver** se a regra
deixa de disparar — o `tsconfig` fixa `module: CommonJS`, onde top-level await não existe; (2) só se
continuar disparando, suprimir por `multicriteria` com `resourceKey=src/main.ts`.

> ⭐ `sonar.issue.ignore.multicriteria` é **uma chave só**. Declarar de novo desativa a anterior em
> silêncio. Como o `.properties` do `api-app` nasce nesta spec, ele terá uma única declaração — mas
> a regra vale para quem editar depois.

### D7 — Hotspots: código, com teste de comportamento onde há comportamento

| Hotspot                                 | Mudança                                           | Risco de regressão                                                                   |
| --------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `S5332` `mailer.module.ts`              | `requireTLS: true`                                | Nenhum no caminho de dev (`jsonTransport`); em SES 587 é o comportamento já esperado |
| `S2245` `s3-upload.service.ts:192`      | `Math.random()` → `crypto.randomInt` no jitter    | Nenhum — o valor só espaça retentativas                                              |
| `S2077` `pgvector.repository.ts:88`     | validação numérica explícita antes do `SET LOCAL` | Nenhum — a constante já é `10`                                                       |
| `S5852` `customer-member.entity.ts:116` | regex sem quantificadores ambíguos                | **Existe** — exige teste de aceitação/rejeição de e-mails antes e depois             |

Zerando os 4, `security_hotspots_reviewed` **some da lista de condições** — comportamento medido em
03/08 no `apps/web`. É o único caminho disponível: `canChangeStatus: false` foi medido hoje neste
projeto.

### D8 — Cobertura: medir o ganho do destravamento antes de escrever teste novo

O alvo é cobrir ~506 linhas. **70 arquivos em 0% concentram 792 delas**, e são controllers, gateways,
guards e repositories — o que integração/e2e exercita. Escrever unitário para eles antes de medir o
ganho do destravamento é trabalho possivelmente jogado fora. A tarefa de medição é uma tarefa de
verdade, com número registrado, e só o **déficit residual** vira teste unitário.

---

## Fluxo de execução

```
Fase 0 — Fundação (sequencial)
  T1 lockfile ──→ T2 helper x-gateway-token ──→ T3 adapter PrismaPg
                                                     │
Fase 1 — Suítes verdes (sequencial, mesma superfície)  │
  T3 ──→ T4 aplicar helper nos specs ──→ T5 agregado verde + medição do ganho
                                                     │
Fase 2 — Correções de painel (paralelo)               ▼
        ├── T6  hotspot S5332  [P]
        ├── T7  hotspot S2245  [P]
        ├── T8  hotspot S2077  [P]
        ├── T9  hotspot S5852  [P]
        └── T10 new_coverage (chat.gateway + plan.entity) [P]
                                                     │
Fase 3 — CI (sequencial)                              ▼
  T11 sonar-project.properties ──→ T12 buildspec.yml ──→ T13 guarda --target=api-app
                                                     │
Fase 4 — Fechamento (sequencial)                      ▼
  T14 déficit residual de cobertura ──→ T15 S7785 (medir → suprimir) ──→ T16 verificação do gate
```

**Por que a Fase 2 é paralela:** os 5 arquivos são disjuntos e nenhum depende do outro. Os testes
envolvidos são unitários, que a `TESTING.md` marca como paralelo-seguros.

**Por que a Fase 3 vem depois da 1:** D1 — buildspec chamando agregado vermelho publica 0,0%.

---

## Riscos

| Risco                                                                 | Sinal                               | Mitigação                                                                                      |
| --------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------- |
| Conflito com o trabalho do Lucas (`feat/sonarqube_api_app`)           | `develop` avança durante a execução | Rebase no início de cada fase; conferir `git log origin/develop -- apps/api-app`               |
| Refactor derruba `new_coverage` (período = `PREVIOUS_VERSION`)        | condição verde vira vermelha        | Conferir por arquivo depois da Fase 2, não só o total                                          |
| CodeBuild sem Postgres (rede/VPC/imagem)                              | agregado cai para unit no CI        | D4: fallback **ruidoso**; se ocorrer, vira bloqueio registrado antes de compensar com unitário |
| Destravar as suítes não render os 506                                 | medição da T5 abaixo do alvo        | T14 fecha o déficit pelo topo do inventário                                                    |
| `qualitygate.wait` voltar por engano ao buildspec                     | build vermelho com gate vermelho    | Nota `⛔ NÃO ACRESCENTE` no arquivo + guarda `sonar-buildspec-check`                           |
| Scan local publicado durante a execução sobrescreve a análise oficial | painel muda sem build               | Depois da Fase 3, publicar **só** pelo CI                                                      |
| 25 testes `skipped` na integração escondendo dívida                   | —                                   | T5 registra o motivo de cada skip; não é obrigação desta spec removê-los                       |

---

## Fora do design (registrado, não resolvido)

- Os **25 testes skipped** da integração — inventariar, não necessariamente destravar.
- `pnpm test:coverage` limpar o `coverage/` mesmo quando falha é comportamento do Vitest; a defesa
  aqui é a ordem das fases, não um patch no runner.
- O deploy do `api-app` depende também das transições de pipeline desabilitadas desde 03/08 — build
  verde não implica implantação.
