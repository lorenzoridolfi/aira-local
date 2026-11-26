# auth-google-401-mascara-indisponibilidade — Specification

## Problem Statement

`POST /auth/google` respondeu **401 `INVALID_GOOGLE_TOKEN` ("Token Google inválido ou expirado")**
de forma persistente, no login real pelo navegador, com um `id_token` **íntegro e dentro da
validade**. O mesmo payload, reenviado minutos depois, respondeu 200 — direto no api-auth (`:3002`)
e via gateway (`:3000`), com e sem `Origin`, seis vezes seguidas. O token não era o problema:
`aud` casa `GOOGLE_CLIENT_ID`, `email_verified=true`, `exp` no futuro.

A causa está em `apps/api-auth/src/infrastructure/google/google-auth.client.ts:20`:

```ts
try {
  const ticket = await this.client.verifyIdToken({ idToken, audience: env.GOOGLE_CLIENT_ID });
  payload = ticket.getPayload();
} catch {
  // Não logamos o id_token (dado sensível).
  throw new InvalidGoogleTokenError('Token Google inválido ou expirado');
}
```

O `catch` é **cego e mudo**. `verifyIdToken` faz duas coisas distintas: (1) baixa o JWKS do Google
(`getFederatedSignonCertsAsync`, HTTP externo) e (2) valida o JWT contra ele. Qualquer falha de (1)
— timeout, DNS, VPN, indisponibilidade do Google — é convertida em "seu token é inválido" e
descartada sem log. Consequências:

- **Status errado**: falha de dependência externa vira 401 (culpa do cliente) em vez de 5xx
  (culpa do servidor). Um retry resolveria, mas nada no contrato sugere isso.
- **Zero diagnóstico**: o `catch` não loga. Não há trilha nenhuma no api-auth para distinguir
  "assinatura inválida" de "não alcancei o Google".
- **Conselho errado ao usuário**: `LoginForm.tsx:158` cai no `catch` genérico e mostra
  "Autenticação com Google falhou. Tente de novo ou use e-mail e senha." — mas a conta MJV
  **não tem** senha local (o próprio formulário bloqueia e-mails `@mjv` com "Usuários MJV devem
  usar Continuar com Google"). O usuário fica sem saída.

A biblioteca **já distingue** as duas famílias (`google-auth-library@10.7.0`,
`build/src/auth/oauth2client.js:609` e `:664`): falha ao obter certificados sai com a mensagem
prefixada por `Failed to retrieve verification certificates: `. Falhas de validação saem com
mensagens próprias (`Invalid token signature`, `Token used too late`, `Wrong recipient, payload
audience != requiredAudience`, `Invalid issuer`, `Wrong number of segments in token`).

### Armadilha: a correção óbvia vaza o id_token no log

Simplesmente logar `err.message` **introduz vazamento de credencial**. As mensagens da lib embutem
o material sensível:

| Origem (oauth2client.js) | Mensagem | Vaza |
|---|---|---|
| `:692` | `'Wrong number of segments in token: ' + jwt` | **o id_token inteiro** |
| `:732` | `'Invalid token signature: ' + jwt` | **o id_token inteiro** |
| `:735,:738,:748` | `... + JSON.stringify(payload)` | claims (e-mail, `sub`, `hd`) |
| `:753,:761` | `'Token used too early/too late, ... : ' + JSON.stringify(payload)` | claims |

O comentário `// Não logamos o id_token (dado sensível)` no código atual é justamente o que impede
a observabilidade hoje. A saída não é escolher entre segredo e diagnóstico: é logar um **motivo
classificado** (rótulo fechado), nunca a mensagem crua.

## Goals

- [ ] Indisponibilidade do JWKS do Google responde **502 `GOOGLE_VERIFICATION_UNAVAILABLE`**, não 401
- [ ] Token genuinamente inválido continua respondendo **401 `INVALID_GOOGLE_TOKEN`** (contrato atual preservado)
- [ ] Toda falha de verificação é logada com um **motivo classificado**, sem jamais emitir o `id_token` nem claims
- [ ] O front distingue os dois casos e dá ao usuário MJV uma instrução acionável no caso 5xx

## Out of Scope

| Item | Motivo |
|---|---|
| Retry/backoff no `verifyIdToken` | A lib já traz `RETRY_CONFIG` própria; empilhar retry aumenta a latência do login sem resolver a classificação, que é o defeito |
| Cache/pré-aquecimento do JWKS no boot | Otimização especulativa; o `OAuth2Client` já cacheia por `cache-control`. Sem medição, não se justifica |
| Reescrever o `catch` cego equivalente em outros clientes (recaptcha, app-provision) | Mesma classe de problema, escopo próprio — registrar em STATE.md como dívida |
| Instrumentar VPN/rede do ambiente local | O defeito é de classificação de erro; a causa transitória concreta não é reproduzível sob demanda |

---

## User Stories

### P1: Falha de infraestrutura não é reportada como token inválido ⭐ MVP

**User Story**: Como usuário MJV, quero que uma falha do serviço de verificação seja reportada como
indisponibilidade temporária, para que eu saiba que devo tentar de novo em vez de acreditar que meu
login está quebrado.

**Why P1**: É o defeito observado. Um 401 é definitivo para o cliente — não convida a retry, e
manda o usuário para um login por senha que a conta MJV não possui.

**Acceptance Criteria**:

1. WHEN `verifyIdToken` rejeita com mensagem prefixada por `Failed to retrieve verification certificates:`
   THEN a rota SHALL responder **502** com `{"code":"GOOGLE_VERIFICATION_UNAVAILABLE"}`
2. WHEN `verifyIdToken` rejeita por assinatura, `aud`, `iss`, `exp` ou formato
   THEN a rota SHALL continuar respondendo **401** `{"code":"INVALID_GOOGLE_TOKEN"}`
3. WHEN `payload.email_verified !== true`
   THEN a rota SHALL continuar respondendo **401** `INVALID_GOOGLE_TOKEN` (inalterado)

**Testes que provam** (`google-auth.client.spec.ts`, alvo `GoogleAuthClient.verifyIdToken`):
- `lança GoogleVerificationUnavailableError quando a busca de certificados falha`
- `lança InvalidGoogleTokenError quando a assinatura é inválida`
- `lança InvalidGoogleTokenError quando o token expirou`
- os 5 casos já existentes seguem verdes

### P1: A causa real fica no log, sem vazar credencial ⭐ MVP

**User Story**: Como quem opera o api-auth, quero saber por que uma verificação falhou, para não
precisar bisecar o serviço quando um usuário reportar 401 com token válido.

**Why P1**: Sem isso, o próximo incidente idêntico custa a mesma investigação do zero — e foi
exatamente o que aconteceu aqui.

**Acceptance Criteria**:

1. WHEN qualquer rejeição de `verifyIdToken` ocorre THEN `GoogleAuthClient` SHALL emitir
   `logger.warn`/`error` com `{ event: 'google.verify_failed', reason: <rótulo fechado> }`
2. WHEN o log é emitido THEN a linha NÃO SHALL conter o `id_token`, nenhum segmento dele,
   nem `email`/`sub`/`hd` — apenas o rótulo
3. O rótulo SHALL pertencer ao conjunto fechado
   `certs_unavailable | signature | expired | clock_skew | audience | issuer | malformed |
   unknown | email_unverified`

> Ajuste na implementação: `clock_skew` (token "used too early") foi separado de `expired`
> porque aponta para relógio do servidor, não para token vencido — diagnósticos opostos.
> `email_unverified` entrou para que todo log emitido pertença ao conjunto fechado.

**Testes que provam** (`google-auth.client.spec.ts`):
- `loga o motivo classificado sem emitir o id_token` — espia o `Logger`, afirma que nenhum
  argumento logado contém a substring do token nem o e-mail do payload

### P2: O front instrui o usuário MJV corretamente

**User Story**: Como usuário MJV, quero uma mensagem que me diga para tentar novamente, em vez de
me mandar usar uma senha que minha conta não tem.

**Why P2**: Depende da P1 para existir um 5xx distinguível; é a camada de apresentação do mesmo bug.

**Acceptance Criteria**:

1. WHEN `POST /auth/google` responde **5xx** THEN o toast SHALL dizer que o serviço está
   indisponível e pedir nova tentativa, sem sugerir e-mail/senha
2. WHEN responde **401** THEN o toast atual ("Autenticação com Google falhou.") SHALL permanecer

**Testes que provam** (`LoginForm.test.tsx`):
- `mostra indisponibilidade quando /auth/google responde 502`
- o teste existente de credencial rejeitada segue verde

---

## Approach

Classificar dentro do `catch` do `GoogleAuthClient`, por prefixo de mensagem, e mapear para dois
erros de domínio. Nada muda no `LoginGoogleUseCase` (já propaga) nem no `DomainExceptionFilter`
(já serializa por `httpStatus`/`code`).

- **Novo erro** em `domain/errors/auth-errors.ts`: `GoogleVerificationUnavailableError`,
  `code = 'GOOGLE_VERIFICATION_UNAVAILABLE'`, `httpStatus = 502` — consistente com
  `SsoExchangeError`/`GoogleProvisioningError` (502) e com o `UPSTREAM_UNAVAILABLE` do gateway.
- **Classificador puro** `classifyGoogleVerifyError(message): Reason` — função exportada e testável
  isoladamente, para que os rótulos não dependam de mock de rede.
- **Log** via `Logger` do Nest, seguindo o padrão de `ses-mailer.client.ts` / `recaptcha.client.ts`
  (`{ event, ... }`), passando **apenas** o rótulo.

### Arquivos

| Arquivo | Mudança |
|---|---|
| `apps/api-auth/src/domain/errors/auth-errors.ts` | + `GoogleVerificationUnavailableError` |
| `apps/api-auth/src/infrastructure/google/google-auth.client.ts` | classificação + log sanitizado |
| `apps/api-auth/src/infrastructure/google/google-auth.client.spec.ts` | + 4 testes |
| `apps/web/src/features/auth/components/LoginForm.tsx` | ramo 5xx no `handleGoogleCredential` |
| `apps/web/src/features/auth/components/LoginForm.test.tsx` | + 1 teste |

### Gate

- `pnpm --filter api-auth test` — suíte do api-auth verde
- `pnpm --filter web test -- LoginForm` — verde
- `tsc -b` dos dois pacotes sem erro novo (baseline do web não é zero — comparar, não exigir zero)
