## O que muda

Leva a **cobertura de teste unitário do `api-app` de 76,12% para 86,63%** na métrica que o
quality gate usa, atendendo ao apontamento do
[painel do Aira-Plataform-Dev-Api-App](https://sonarlab.mjv.com.br/dashboard?id=Aira-Plataform-Dev-Api-App).

**Nenhum arquivo de produção é alterado.** São 21 arquivos de spec e os 3 documentos da
spec em `.specs/features/sonar-api-app-cobertura-85/`.

| | Cobertas / Total | `coverage` do Sonar | Arq / testes |
| --- | ---: | ---: | ---: |
| Base (`57dfb0f4`) | 3.000 / 3.941 | 76,12% | 129 / 964 |
| **Esta MR** | **3.414 / 3.941** | **86,63%** | **148 / 1.294** |

**+414 unidades cobertas, +10,51 pontos, +330 testes.** Folga de 64 unidades sobre os 85%.

## ⚠️ A métrica não é a do `Coverage summary` do Vitest

O Sonar usa `(linhas cobertas + condições cobertas) / (linhas + condições)`, não cobertura
de linha nem statements. Planejar pelo `Statements` do Vitest subestima o esforço. O
comando de verificação é o que o próprio buildspec já roda:

```bash
env -u DATABASE_URL pnpm --filter api-app test:coverage:unit
node scripts/dev/lcov-floor-check.mjs --lcov=apps/api-app/coverage/lcov.info --piso=86 --strict
# [lcov-floor-check] cobertura 86.6% (3414/3941 unidades em 309 arquivos) — acima do piso de 86%.
```

## 🔴 O painel só muda quando isto chegar a `homolog`

Os 6 projetos do CodeBuild disparam de `homolog`, não de `develop`. **Fechar esta MR não
move o gate** — é preciso o merge `develop → homolog` em seguida.

## Onde os testes entraram

Quatro ondas, da maior para a menor densidade de retorno:

- **Controllers de `presentation`** (+186 unidades) — `email-templates`,
  `workspace-documents`, `users`, `plans`, `chat`, `internal-migrate`, `/health/ready`.
- **7 repositórios Prisma** (+106) — `document`, `workspace`, `workspace-member`, `plan`,
  `upload`, `email-scenario`, `email-message`.
- **Repositórios de mock + estabilização do `uploads`** (+41).
- **Use cases e infraestrutura** (+81) — `provision-customer-admin`, `verify-credentials`,
  `find-user-by-email`, `RedisService`, `PrismaService`.

Os testes travam comportamento, não linha executada. O que ficou registrado, em especial:
o par `{ id, tenantId }` em toda operação de repositório (sem o tenant no `where`, um id
vazado dá leitura cruzada entre clientes); as quatro falhas de `verify-credentials` serem
**indistinguíveis** entre si (distinguir viraria enumeração de usuários); e a guarda de
formato de UUID do `PrismaService.withTenant`, que é o único anteparo entre o `tenantId` e
uma interpolação string dentro de `$executeRawUnsafe` — se ela cai, cai a RLS junto.

## 🐛 De quebra: `uploads.controller.spec.ts` deixa de flakar

Sete dos onze testes trafegavam **5 MiB por requisição** via `supertest`. Isolado o arquivo
passava em 2,7 s; na suíte completa (129 arquivos, cobertura v8 + transform swc) os sete
estouravam os 30 s de timeout. O sintoma no painel era `uploads.controller.ts` a 40%,
lendo como falta de teste — falta não havia, faltava tempo.

Convertidos para chamada direta ao controller (o padrão do resto da suíte):
**11 → 20 testes, 622 ms → 235 ms, cobertura 93,8%**. O que a chamada direta não exercita
virou asserção explícita: o status HTTP dos erros de domínio saiu para o campo `httpStatus`
(que é o que o `DomainExceptionFilter` lê, e ele tem spec própria) e os `@HttpCode` das 5
rotas viraram teste sobre metadado — sem isso, trocar o 204 do `abort` por 200 não
quebraria nada. Os 4 testes de `POST /uploads` seguem por HTTP de propósito: são JSON
pequeno e são o que sobra exercitando roteamento e filtro montados.

## Como isto foi verificado

| Critério | Resultado |
| --- | --- |
| `coverage` ≥ 85% | **86,63%** (`lcov-floor-check --piso=86 --strict` sai 0) |
| Suíte unitária verde | **exit 0** em **5 execuções completas seguidas**, sem `DATABASE_URL` |
| `pnpm typecheck` | **157** erros (base 158 — um pré-existente corrigido de passagem) |
| `pnpm lint` | 92 erros / 197 warnings — **idêntico** à base |
| Denominador intacto | `git diff origin/develop` do `sonar-project.properties` e das duas configs de vitest está **vazio** |
| Integração / e2e | **nenhum** arquivo de `test/integration`, `test/e2e` ou das configs deles foi tocado |

**Cada um dos 21 arquivos foi validado por mutação**: a linha de produção que o teste
afirma foi quebrada de propósito, a suíte ficou vermelha no teste esperado, e o arquivo foi
restaurado (`git diff --stat` vazio conferido). A tabela com as 21 mutações, o teste que
caiu em cada uma e o registro de medição onda a onda estão em
`.specs/features/sonar-api-app-cobertura-85/tasks.md`.

## Armadilha que vale para a próxima onda

Os specs novos chegaram a levar o `pnpm typecheck` de **158 para 211 erros sem que nenhum
teste falhasse**. A causa é `.mock.calls[0][0]` sob `noUncheckedIndexedAccess` — a forma
correta é `.mock.calls[0]![0]`. É a mesma família do `vi.fn(async () => X)` que já custou
uma medição errada neste projeto: **suíte verde não denuncia, então rodar `tsc` depois de
escrever teste é obrigatório aqui.**

## Estoque

Ondas não executadas, ~155 unidades, o que levaria a ~90%: `pgvector.repository` (21),
`s3-upload.service` (18), `prisma-customer-member` (24), `prisma/user.repository` (23),
`prisma-subscription-cycle` (18), `auth-provision.client` (15), `ses-mailer.service` (15),
os 2 middlewares (20). Fora do plano por baixo valor de regressão: `main.ts` e os
`*.module.ts`.
