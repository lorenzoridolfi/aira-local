# SUMMARY — Convite por link de aceite

**Branch:** `feat/invite` · **Status:** código concluído (T1–T28); **T29 pendente — é passada humana**
**Data da medição:** 2026-09-11 (fase 7) · Requisitos em [`spec.md`](./spec.md) · Decisões em
[`context.md`](./context.md) · Arquitetura em [`design.md`](./design.md) · Tasks em
[`tasks.md`](./tasks.md)

---

## 1. O que passou a existir

Antes desta entrega o botão "Convidar" do `customer-admin` **não convidava ninguém**: não havia tabela
de convites, o e-mail estava atrás de um stub `501`, e o convidado não teria como definir senha
(`/auth/forgot-password` e `/auth/reset-password` seguem `NotImplementedException`). Ver D-CLA-01 no
STATE.md para os três fatos verificados contra `develop`.

O que passou a existir:

- **`invitations` como entidade de primeira classe** — `token_hash` (SHA-256; o token em claro só
  existe no retorno de `create()`), `expires_at`, `role`, `invited_by`, RLS, `CHECK` de status e
  índice único parcial em `(tenant_id, email) WHERE status='pending'`.
- **O `User` nasce só no aceite.** Nada de conta `pending` sem senha ocupando assento sem poder entrar.
- **Fluxo público de aceite** — `GET /app/invitations/:token` e `POST /app/invitations/:token/accept`
  na `api-app`, liberados no gateway, protegidos por `GatewayOriginGuard` + `ThrottlerGuard`.
- **Tela `/convite/:token`** (`AcceptInviteView`), fora do `AuthGuard`, ao lado de `login`.
- **Reenviar, revogar e listar convites pendentes** nas duas telas de gestão de membros.
- **Assentos passam a contar convites pendentes não expirados**, e o assento é liberado no instante do
  vencimento — sem job, por derivação de `expires_at <= now()` (D3).
- **Migration de backfill** converte cada `User status='pending'` legado em um convite já expirado e
  remove o usuário, liberando assentos no deploy (CLA-US-08).
- **Ramo MJV intocado** (RN-CLA-022/023): o convite `@mjv.com.br` continua idêntico ao de antes.

---

## 2. Portões — medidos em 2026-09-11, fase 7

| Portão | Resultado | Veredito |
| --- | --- | --- |
| `api-app` `tsc --noEmit` | **134 erros** (base de `develop`: **142**) | ✅ **delta −8**, zero em código de produção |
| `api-app` `vitest run --maxWorkers=4` | **174 arquivos / 1688 testes**, 0 falhas | ✅ contagem conferida contra `find src -name "*.spec.ts" \| wc -l` = **174** |
| `api-app` integração de `invitations` | **2 arquivos / 29 testes**, 0 falhas | ✅ contra banco real |
| `api-gateway` `tsc --noEmit` | **0 erros** | ✅ |
| `api-gateway` `vitest run` | **22 arquivos / 202 testes**, 0 falhas | ✅ contagem conferida = **22** |
| `web` `tsc --noEmit` | **0 erros** | ✅ |
| `web` `vitest run --maxWorkers=2` | **279 arquivos / 3425 testes**; **278 arquivos verdes**, 1 falho | ⚠️ as **2 falhas são pré-existentes** — `SquadSessionCard.test.tsx` ("Ideation workshop"), feature `aira-squad`, não tocada por esta entrega, reproduz com a árvore limpa |
| `web` `eslint` | **não existe** | ⚪ `apps/web` não tem `eslint.config.*`; o script `lint` falha com "eslint não é reconhecido". Os portões do front são `typecheck` e `test`, e só |

> ⚠️ **A contagem de arquivos é parte do portão, não enfeite.** Conferida nos três apps contra o
> `find`: web **279** (= 276 da base + 3 arquivos novos), api-app **174**, gateway **22**. Com o
> paralelismo padrão as duas suítes descartam arquivos **em silêncio** — verde sem contagem não vale
> (todo do STATE.md, medido em 09-10/09/2026 no web e em 11/09/2026 também na api-app).

> ⚠️ **O portão `typecheck` da `api-app` já nascia vermelho.** 142 erros na base, todos em arquivos de
> teste (`TS2532`/`TS18048` de indexação de array sob `strict`, `TS2503 Cannot find namespace 'vi'`).
> Enquanto ninguém limpar a suíte, o critério utilizável é **delta**, não "verde" — e esta entrega
> fechou 8 deles de brinde (`vi.Mocked<T>` → `import { type Mocked } from 'vitest'`).

Comandos exatos:

```bash
pnpm --filter api-app typecheck
pnpm --filter api-app exec vitest run --maxWorkers=4
pnpm --filter api-app exec vitest run --config vitest.integration.config.ts test/integration/invitations
pnpm --filter api-gateway typecheck && pnpm --filter api-gateway test
pnpm --filter web typecheck
pnpm --filter web exec vitest run --maxWorkers=2
```

---

## 3. Os 6 pontos abertos do design §16 — respondidos **por medição**

### 1. O path que chega a `isPublicPath` inclui `/app`? (§11)

**Sim, inclui.** Medido na saída do próprio `invitations-public-path.spec.ts`, onde a linha
`incoming request` do gateway mostra `{"method":"GET","url":"/app/customers",...}` — o prefixo está
lá, e é só depois que o `@fastify/reply-from` reescreve para `/customers`.

Consequência: a regra foi escrita **ancorada e com o prefixo**
(`auth.helpers.ts:164-165`), não como `startsWith('/app/invitations')`:

```ts
if (/^\/app\/invitations\/[^/]+$/.test(path)) return true;
if (/^\/app\/invitations\/[^/]+\/accept$/.test(path)) return true;
```

Um `startsWith` teria liberado `/app/admin/customers/:id/invitations` — listar, reenviar e revogar —
para qualquer um sem sessão. Os testes negativos que guardam isso estão em
`auth.helpers.spec.ts:390-402`.

### 2. `@nestjs/throttler` na versão presente expressa tracker por token? (§6.2)

**Sim — `getTracker` existe na v6.5.0. E foi rejeitado por medida, não por falta de suporte.**

Chavear o balde pelo token dá **proteção zero**: cada tentativa de força bruta carrega um token
diferente, logo cada palpite cai num balde próprio que nunca enche — e ainda dá ao atacante uma
alocação de memória por palpite. O limite por IP é o que protege aqui. **Não é follow-up pendente: é
requisito medido e descartado**, com a razão no comentário de `app.module.ts:81-86`.

⚠️ **A medição colateral, essa sim, muda o que o limite significa:** o tracker padrão é `req.ip`, a
`api-app` só recebe tráfego pelo proxy e o Express está **sem** `trust proxy` — então `req.ip` é
sempre o IP do gateway. Na prática o limite é **global por rota, não por cliente**: barra força bruta
de token de forma absoluta, mas permite que um único atacante consuma a janela e **atrase o aceite de
quem foi convidado de verdade**. O limite por cliente pertence ao gateway, e lá o quadro é o mesmo
(o `Fastify()` também não seta `trustProxy`; os limites de `/personas` e `/squad` já sofrem disso
hoje). Fechar de verdade exige `trustProxy` + um XFF confiável — decisão de infra. **Em Todos no
STATE.md.**

### 3. Como o filtro global mapeia `DomainError.code` → status HTTP, e 410 é usável? (§6.2)

**Não existe mapa, e não precisa.** `DomainError` declara `httpStatus` como membro abstrato
(`domain/errors/domain-error.ts:3`) e o `DomainExceptionFilter` global honra o valor. Cada erro traz o
próprio status:

| Erro | Status | Por quê |
| --- | --- | --- |
| `InvitationInvalidError` | **410** | O recurso existiu e deixou de valer. 404 sugeriria URL errada. Os **quatro** motivos (inexistente, expirado, revogado, consumido) respondem o mesmo 410 com a mesma mensagem — RN-CLA-019 |
| `InvitationSeatUnavailableError` | **409** | Distinguível **de propósito** (D11): é a única falha que o convidado pode agir sobre, procurando o administrador |
| `WeakPasswordError` | **422** | |
| (quarto erro do módulo) | **404** | |

Respondido antecipadamente na T5, antes da T19 que deveria medi-lo.

### 4. `PasswordService` é exportado pelo `UsersModule`? (§6.3)

**Não.** O `UsersModule` o declara em `providers` mas **não** o exporta — importá-lo não o tornaria
injetável. Solução: provê-lo de novo no `InvitationsModule`
(`presentation/invitations/invitations.module.ts:10-24`).

É seguro porque a classe não tem estado nem dependência — é uma casca sobre `argon2` com os
parâmetros de custo no default da lib, e duas instâncias produzem e verificam os mesmos hashes. A
alternativa (exportar do `UsersModule`) mexeria num módulo com middleware interno próprio para ganhar
nada.

### 5. `BulkInviteMembersModal` tem terceiro chamador além das duas telas? (§10.1)

**Não.** Varredura em `apps/web/src`: os únicos usos fora do próprio arquivo e do seu teste estão em
`features/settings/components/MembersList.tsx` (import na linha 72, render na 928). As duas telas —
drill-in MJV e Visão geral do cliente — chegam ao modal **através do `MembersList`**, não direto.
Logo, mudar a assinatura do modal tem exatamente um ponto de impacto.

### 6. Destino do CTA de upgrade (§10.3)

**Continua sendo decisão de produto, e não foi inventada.** A Visão geral passou a exibir o aviso de
assentos esgotados (`TenantOverviewView.tsx:115-123`) **sem CTA**: o texto aponta a única saída que o
cliente executa sozinho hoje — revogar um convite pendente — e menciona falar com quem cuida do
contrato. Quando o destino existir (mailto do comercial? URL de planos? tela de upgrade?), ele entra
ali como `<Button asChild><a href=…>`. **Em Todos no STATE.md, marcado `[PO]`.**

⚠️ Detalhe de acessibilidade que não pode se perder na hora de acrescentar o CTA: o aviso é
renderizado **pela tela**, e não dentro do `inviteDisabledReason` do `MembersList`. Aquele campo vira
`TooltipContent`, e link clicável dentro de tooltip não é alcançável por teclado — o `aria-disabled`
do botão existe justamente para o tooltip ser acessível.

---

## 4. SPEC_DEVIATIONs registradas na execução

1. **T1 — o backfill virou migration própria** (`20260911000001_backfill_pending_users_to_invitations`),
   separada da DDL. É a única forma de o teste executar o SQL **literal** que vai para produção, em
   vez de uma cópia que envelhece: o teste lê o arquivo e o roda.
2. **T1 — `@db.Timestamptz()` nas 5 colunas de data**, não previsto no desenho. Sem declarar,
   `prisma migrate diff` acusava drift em 6 colunas; e timestamp sem fuso seria pior que drift — o CAS
   do aceite compara `expires_at` com `now()` do banco, e a comparação passaria a depender do fuso da
   sessão. Junto veio o **`CHECK (status IN ('pending','accepted','revoked'))`**, que é o que impede
   alguém gravar `'expired'` e desfazer D3 em silêncio.
3. **T3 — a suíte de e-mail não foi movida; foi duplicada na função.** A task pedia "mover a suíte"
   *e* "os testes existentes continuam verdes **sem edição**" — as duas coisas não cabem juntas,
   porque os casos existentes exercitam `CustomerMember.create()`, não a função.
   `customer-member.entity.spec.ts` ficou **intocado** e `domain/shared/__tests__/email.spec.ts`
   carrega a mesma tabela batendo na função direto.
4. **T5 — desvio de comportamento: `create()` valida o e-mail antes de normalizar**, então
   `' a@b.com '` é **reprovado**, não aparado. É o comportamento de `CustomerMember.create()`, cuja
   tabela de contrato fixa esses dois casos como inválidos; aparar aqui faria o mesmo e-mail passar
   por um caminho e falhar no outro. **Consequência:** aparar é papel do DTO.
5. **T8 — a janela de concorrência que a task mandava fechar NÃO EXISTE.** Escrevi um
   `pg_advisory_xact_lock` por tenant e o **removi depois de derivar a aritmética**: o aceite converte
   um pendente reservado em um ativo, 1 para 1, então `used` nunca sobe — o aceite é **neutro em
   assento**. O lock só serializaria uma rota **pública e sem sessão**, dando a quem quisesse uma fila
   para encher de graça. ⚠️ O primeiro teste que escrevi para essa task **afirmava o comportamento
   errado e passou a falhar contra código certo**. Está registrado como lição: ao escrever teste de
   concorrência, derivar a aritmética **antes** de fixar a expectativa.
6. **T16 — a task descobriu um buraco de segurança pré-existente, não só extraiu um guard.** O
   `GatewayContextGuard` checava `x-gateway-token` **depois** do early-return de `isPublic`: qualquer
   rota `@Public()` ficava sem prova nenhuma de que a requisição veio do gateway. Não incomodava
   porque as `@Public` eram de health — mas a de aceite **escreve usuário e senha**. A checagem foi
   extraída para `assertGatewayOrigin` (uma única comparação do segredo no app, com teste afirmando
   que as duas superfícies usam o mesmo código e não cópias).
7. **T21 — escopo mantido, lacuna registrada.** A task era só `isPublicPath`. Ao rodar o teste dela
   descobri que **o gateway grava o token de aceite no log por dois caminhos** (`req.url` e o campo
   `source` do `@fastify/reply-from`). Ficou **fora** desta entrega porque são duas interceptações
   globais do logger — mexer ali afeta toda linha de requisição do gateway e pede teste próprio.
   Detalhe no item 5.3 abaixo.
8. **T26/T27 — o Customer Admin lista convites num controller e age em outro.**
   `GET admin/organization/invitations` é self-scoped (`@TenantId()`); reenviar e revogar só existem
   em `admin/customers/:customerId/invitations/...` (`@ManagedCustomerId()`). O front preenche o
   `:customerId` com o `organizationId` real, que para um caller de cliente é **inerte** (o tenant sai
   do token) — decisão registrada em `use-org-access.ts:54-58`. Ampliar o `OrganizationController`
   ficou fora de escopo. ⚠️ O que **não** pode acontecer é o caminho de cliente passar a ler o
   `:customerId` da URL: é exatamente o vazamento cross-tenant que o `@ManagedCustomerId()` fecha.

---

## 5. O que ficou aberto — e por quê

### 5.1 `APP_PUBLIC_URL` nos secrets — ⚠️ **falha silenciosa em produção, o risco de maior grau**

A env nasce com default `http://localhost:5173` (`config/env.ts:50`, padrão do arquivo, que dá default
a tudo). **Se o secret não a carregar, o boot NÃO falha:** o convite é criado, o e-mail sai, e o link
aponta para `localhost`. O convidado clica e nada abre — e ninguém fica sabendo.

- ✅ **Metade de código, feita:** a env existe, o risco está documentado no próprio `env.ts`, o link é
  montado a partir dela (`send-invitation-email.service.ts:45`), e o literal
  `'https://app.aira.com.br'` que estava cravado em `invite-customer-members.usecase.ts` foi trocado
  pela env. Coberto por `config/__tests__/env.spec.ts`.
- ✅ **Local, fechado em 14/09/2026:** as três envs (`APP_PUBLIC_URL`, `INVITE_RATE_LIMIT_TTL`,
  `INVITE_RATE_LIMIT_MAX`) entraram no payload do secret `local/aira/app` em
  `scripts/dev/provision-aws.mjs` e no `.env.example` da raiz. Era obrigatório e não cosmético:
  aquele bloco reescreve o secret **inteiro** com `UpdateSecret`, então um valor posto à mão
  desapareceria na próxima execução de `pnpm infra:provision`.
- ⬜ **Metade de operação, aberta:** carregar `APP_PUBLIC_URL` nos secrets de **dev, homolog e prod**.
  O `aira/{env}/app` nasce **vazio** do CDK (`secrets-construct.ts:34-39` diz "preencher após o
  deploy") e o conteúdo dele não mora em código — não há commit que resolva isso.
  **Conferir no primeiro deploy**, clicando no link de um e-mail real — é o item 1 da passada manual.

**Reforçado em Todos no STATE.md.**

### 5.2 O rate limit do aceite é global por rota, não por cliente

Ver §3.2. O que falta não é código desta entrega: é `trustProxy` + XFF confiável no gateway, e
`config.rateLimit` no proxy `/app` (que hoje **não tem** — `/personas` e `/squad` têm). **Em Todos no
STATE.md.** O limite por **token** não é follow-up: foi medido e descartado com razão.

### 5.3 ⚠️ **SEGURANÇA — o gateway grava o token de aceite no log, por dois caminhos**

Medido em 11/09/2026. O token viaja no path, e o gateway loga com `disableRequestLogging: false` e
**sem `redact`**:

1. `req.url`, na linha `incoming request` — **com** o prefixo `/app`;
2. o campo `source` do `@fastify/reply-from`, na linha `fetching from remote server` — já **sem** o
   prefixo, porque é o path reescrito.

Mascarar só o primeiro deixa o segundo vazando. Quem tiver leitura de log tem os convites em aberto
por 7 dias, e **cada um cria um usuário com senha**. O lado da `api-app` **já está coberto**
(`common/logging/mask-invitation-token.ts`, plugado como serializer de `req` no `AppModule`); o do
gateway, não. O conserto é um helper próprio que aceite as duas formas (com e sem `/app`), aplicado em
`serializers.req` **e** num `redact` com censor sobre `source` — duas interceptações globais, logo com
teste próprio. **Em Todos no STATE.md; candidato a quick mode imediato.**

### 5.4 RLS não está em vigor em lugar nenhum — a role de conexão é superuser

Medido ao implementar a T1: `SELECT usesuper` devolve `t` para a role `aira`. Postgres **ignora row
security** para superusers, e `FORCE ROW LEVEL SECURITY` não os alcança. Consequência: **todo**
`CREATE POLICY` do schema é decorativo hoje — o isolamento por tenant é sustentado apenas pelo
`withTenant` e pelos `WHERE tenant_id` da aplicação. A policy de `invitations` nasceu com a chave
certa (`app.tenant_id`, não o `app.current_tenant_id` de `uploads`/`documents`) mesmo assim. Correção
é de infra. **Em Todos no STATE.md.**

### 5.5 ✅ **Decidido na T30:** a regra "um usuário, um cliente" vale no CONVITE, não no aceite

Era a lacuna que a T8 deixou explicitamente para T15/T30 decidir: alguém convidado para A que vira
usuário de B **entre** o convite e o aceite consegue existir nos dois.

**Decisão: a regra permanece aplicada só no momento do convite** (`findByEmailGlobally` em
`invite-customer-members.usecase.ts:196-199`), e a checagem dentro da transação de aceite segue
**escopada ao tenant** (`prisma-invitation.repository.ts:231-236`).

**Por quê, e não é preferência:** repetir a busca global dentro da transação seria **pior**. No dia em
que a RLS entrar em vigor (§5.4), ela filtraria a consulta ao tenant corrente e a checagem "global"
passaria a **mentir em silêncio** — aprovando o que deveria recusar, sem sintoma. A checagem
escopada ao tenant é a que importa para o risco real: é o `@@unique([tenantId, email])` e é onde mora
a possibilidade de sobrescrever a senha de uma conta existente (fechada por `INSERT` explícito, com
teste de regressão comparando o hash antes e depois).

**Consequência aceita, não mascarada:** a janela entre convite e aceite fica aberta, e a regra de
plataforma é de **admissão**, não de invariante contínua. Fechá-la de verdade pede a checagem global
subir para o caso de uso do aceite, **fora** do `withTenant` — trabalho de uma quick mode, a ser feito
**junto** com a entrada da RLS, não antes. Registrado como todo com esta condição.

### 5.6 Outros follow-ups já registrados em Todos no STATE.md

- **O KPI `pendingInvites` do overview MJV é MOCK, não dado** — `tenant-usage.mock.ts:132`. Com a
  tabela `invitations` a consulta real passa a existir; ligar os dois é barato e ficou fora para não
  inflar escopo.
- **BUG PRÉ-EXISTENTE: o e-mail de convite a consultor MJV NUNCA é enviado** — id divergente entre o
  seed (`onboarding.invite.mjv-member`, hífen) e o código (`...mjv_member`, sublinhado). Desde que o
  cenário existe, todo convite MJV é registrado como falha de envio e ninguém recebe nada. **Não
  corrigido aqui** porque o ramo MJV está declarado intocável (RN-CLA-022) e o conserto muda
  comportamento. Guardado por `scenario-catalog.spec.ts`, que cruza os dois lados e falha se aparecer
  uma **segunda** divergência.
- **`seats.limit = 0` significa duas coisas** — "plano sem teto" e "zero assentos" chegam ao front como
  o mesmo `0`. A coerção é antiga e foi preservada de propósito; quem decide o cap do convite enxerga
  o `null` correto, só a tela vê o `0`.
- **`tsc` da `api-app` vermelho na base** (134 hoje, 142 antes) — enquanto não for limpo, um erro de
  tipo novo se esconde no meio dos demais.
- **Reimplementar redefinição de senha reusando o mecanismo de token do convite** — a rota de aceite
  resolve o **primeiro** acesso; quem esquecer a senha depois continua sem caminho.
- **Housekeeping opcional** para materializar convites expirados (só serve a relatório; se entrar,
  precisa de lock).
- **Mock de `fetch` posicional quebra inteiro quando o hook ganha uma requisição** — lição medida
  nesta entrega: 12 testes falharam com erros sem relação com o que afirmavam. Os dois arquivos
  passaram a responder **por URL**; outros arquivos do repo ainda usam o padrão posicional.
- **O catálogo estático de cenários de e-mail do front é só fallback** e pode divergir do banco em
  silêncio — o sintoma é um cenário que pisca na tela e some.

---

## 6. ⬜ T29 — a passada manual, que nenhum teste substitui

**Não executada: exige um `customer-admin` e um `mjv-admin` reais, num ambiente com banco e e-mail de
verdade.** É o portão que substitui o CI do front (skill `aira-front`), e o roteiro está em
[`tasks.md` §T29](./tasks.md). Os oito caminhos, por pessoa:

| # | Caminho | O que confirmar |
| --- | --- | --- |
| 1 | Convidar com perfil **User** | e-mail chega → **o link NÃO aponta para `localhost`** (§5.1) → abre → nome + senha → login funciona → usuário na lista |
| 2 | Convidar com perfil **Admin** | o aceito entra como `customer-admin` |
| 3 | **Reenviar** | e-mail novo chega e **o link antigo para de funcionar** |
| 4 | **Revogar** | link para de funcionar, assento liberado na hora |
| 5 | **Expirado** (forçar `expires_at` no passado) | some da listagem, assento livre, mesmo e-mail reconvidável |
| 6 | **Assentos esgotados** | ação indisponível com motivo e caminho de contato |
| 7 | **Drill-in MJV** | convite de e-mail de cliente segue o fluxo novo; convite `@mjv.com.br` **idêntico ao de antes** |
| 8 | **Não-regressão** | `mjv-admin` e `mjv-member` na gestão de membros |

⚠️ **O item 1 é o que fecha o risco de maior grau desta entrega.** Um link para `localhost` num e-mail
real é a falha silenciosa da §5.1, e é a única forma de confirmá-la.

⚠️ **Antes de tudo:** rodar `prisma migrate deploy` no ambiente — as duas migrations precisam ser
**aplicadas**, não só criadas (`migrate dev --create-only` não aplica; lição L-10 do STATE.md, com 500
em runtime como sintoma).
