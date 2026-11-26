# Medição de cobertura do api-auth — T17

**Quando**: 2026-08-04, na worktree `Plataform-sonar-api-auth`, branch `fix/sonar-api-auth`
**Como**: `pnpm --filter api-auth run test:coverage` (vitest 4.1.5 + provider v8, Node 24.15)
**Conta**: `(LH + BRH) / (LF + BRF)` agregada do `coverage/lcov.info` — a fórmula do Sonar, não o `text-summary` do vitest (que imprime linhas e ramos separados e não prevê o painel)

---

## Resultado

| | Antes (develop @ d624a7eb) | Agora | Alvo |
| --- | ---: | ---: | ---: |
| Suíte | 87 testes / 14 arquivos | **156 testes / 19 arquivos** | — |
| Cobertura publicada no painel | 0,0 % | *a medir em T18* | ≥ 85 % |
| Fórmula do Sonar, com exclusões D2 | 83,15 % | **95,83 %** | ≥ 86,30 % |
| Elementos descobertos | 75 de 445 | **19 de 456** | ≤ 61 |

**Alvo atingido com 9,5 pontos de margem.** A T16 (varrer os restos) **não foi executada** — a condição de disparo era medir abaixo de 86,30 %.

### Por que o alvo local é 86,30 % e não 85 %

O painel do `apps/web` publicou 71,90 % onde esta mesma conta previa 70,59 % — viés de **−1,31 ponto**, direção conservadora. É um único ponto de calibração, de outro projeto, com o mesmo analisador de JS/TS. Somar o viés ao corte de 85 % dá 86,30 % como equivalente local seguro.

⚠️ **A diferença entre 95,83 % e o que T18 medir no painel é o novo ponto de calibração** deste preditor. Registrar lá.

---

## O que fechou os 56 elementos

| Tarefa | Alvo | Elementos previstos | Estado depois |
| --- | --- | ---: | --- |
| T10 | `ses-mailer.client.ts` | 15 | 100 % |
| T11 | `redis-token.client.ts` | 12 | 100 % |
| T12 | `correlation-id.middleware.ts` | 10 | 100 % |
| T14 | `internal-roles.controller.ts` | 9 | 100 % |
| T15 | `auth-errors.ts` | 8 | 100 % |
| T13 | `domain-exception.filter.ts` | 2 | 100 % |

A previsão da fase Tasks era 56 elementos → 19 descobertos → 95,7 %. Medido: **19 descobertos, 95,83 %**. O denominador subiu de 445 para 456 porque as correções de T7/T8 acrescentaram linhas e ramos (a validação linear de e-mail tem mais ramos que a regex que ela substituiu).

---

## Os 19 elementos que continuam descobertos

Conferido linha a linha no código, não deduzido do relatório:

| Arquivo | Linhas | Cond. | O que é (linha) |
| --- | ---: | ---: | --- |
| `presentation/auth/auth.controller.ts` | 3 | 3 | os stubs `forgot-password`/`reset-password` (251-256) e o `clearCookie` do path legado `/auth` (299) |
| `config/secret-loader.ts` | 0 | 4 | ramos do `catch` do SDK: `AWS_REGION`/`AWS_ENDPOINT_URL` ausentes (50-51) e a decisão `fatal` por `NODE_ENV` + nome do erro (70-77). As linhas estão 100 % cobertas; faltam combinações de ramo |
| `infrastructure/app/app-provision.client.ts` | 2 | 2 | o `!res.ok` do `findByEmail`, que lança `GoogleProvisioningError` com status e corpo (91-92) |
| `config/env.ts` | 2 | 1 | `console.error` + `process.exit(1)` quando o Zod reprova o ambiente (42-43) — não exercitável sem derrubar o runner |
| `infrastructure/token/jwt-token.service.ts` | 1 | 0 | `defaultConfigFromEnv()`, a fábrica que lê as chaves do `env` (95) |
| `presentation/auth/guards/csrf.guard.ts` | 0 | 1 | o ramo `Array.isArray(headerValue)` do `x-csrf-token` (22) — header repetido |

Nenhum é código morto e nenhum é grande: são 19 de 456 elementos (4,2 %). Fechá-los é a T16, disponível se o painel medir abaixo do corte.

## Fora do denominador (decisão D2)

`src/main.ts` e `src/**/*.module.ts`, declarados em `sonar.coverage.exclusions`. São bootstrap do Nest e fiação de DI: 20 linhas e 2 condições, 15 delas descobertas. Sem a exclusão a mesma suíte mede 92,90 % de linhas — ainda acima do corte, mas com quase 3 pontos de ruído que teste nenhum protege.

---

## Como reproduzir

```bash
cd apps/api-auth && pnpm run test:coverage
# depois, a conta do Sonar sobre o lcov, ignorando main.ts e *.module.ts:
python3 - <<'EOF'
import collections
data=collections.OrderedDict(); cur=None
for l in open('coverage/lcov.info'):
    l=l.strip()
    if l.startswith('SF:'): cur=l[3:]; data[cur]={'LF':0,'LH':0,'BRF':0,'BRH':0}
    elif l[:3] in ('LF:','LH:'): data[cur][l[:2]]=int(l.split(':')[1])
    elif l.startswith('BRF:'): data[cur]['BRF']=int(l.split(':')[1])
    elif l.startswith('BRH:'): data[cur]['BRH']=int(l.split(':')[1])
sel=lambda k: not (k.endswith('main.ts') or k.endswith('.module.ts'))
t=[sum(v[m] for k,v in data.items() if sel(k)) for m in ('LF','LH','BRF','BRH')]
print(f"{(t[1]+t[3])/(t[0]+t[2])*100:.2f}%")
EOF
```
