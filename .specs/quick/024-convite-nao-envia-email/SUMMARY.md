# 024 — Convite do `customer-admin` volta "enviado" e o e-mail nunca chega

## Sintoma

Logado como `customer-admin`, convidar alguém como `user` devolve sucesso na tela e cria a
linha em `invitations` — e nenhum e-mail chega. **Nenhum erro em lugar nenhum da UI.**

O rastro estava só na auditoria:

```
2026-09-14 15:16:07.714 | Falha no envio de convite | warning | henriques.pessoal@gmail.com: Cenário não encontrado
2026-09-14 15:16:07.667 | Convite enviado           | info    | henriques.pessoal@gmail.com
```

O silêncio é por desenho, não por defeito: a RN-CLA-021 manda o envio **não** reverter o
convite, então `SendInvitationEmailService.send` engole a exceção e só audita `warning`
(`send-invitation-email.service.ts:76-90`). Isso é correto — mas deixa qualquer falha de
envio invisível para quem convida. As duas causas abaixo se esconderam exatamente aí.

## Causa

Eram **duas falhas empilhadas**. A primeira mascarava a segunda: corrigir só uma manteria o
sintoma idêntico.

### B1 — `email_scenarios` sem a linha `onboarding.invite.accept` (dado, não código)

`GetMessageUseCase` consulta a **tabela** antes de cair no default do código:

```ts
const scenario = await this.scenarioRepo.findById(input.scenarioId);
if (scenario?.deletedAt !== null) throw new ScenarioNotFoundError();  // 'Cenário não encontrado'
```

Com a linha ausente, `scenario` é `undefined`, `undefined !== null` é verdadeiro e o cenário
é recusado **mesmo existindo** em `scenario-defaults.ts:109`. O banco local tinha 32 cenários,
e `onboarding.invite.accept` não estava entre eles — `onboarding.invite.accept**ed**`, que é
outra coisa (notificação "Onboarding completo"), estava, o que torna a diferença fácil de não
ver numa listagem.

Não é defeito de código: `prisma/seed.ts:63` já cria a linha. **O seed é que não tinha rodado
neste banco** depois que a feature `convite-por-link-de-aceite` a introduziu. É a mesma
armadilha que o comentário em `seed.ts:56-61` já documenta para `mjv-member`/`mjv_member` —
cenário que existe "só no código" falha em silêncio.

### B2 — `requireTLS: true` é incompatível com o Mailhog (código)

Atrás de B1 havia uma segunda parede. O transporter era construído com `requireTLS: true`
fixo (`mailer.module.ts`), e o Mailhog — o capturador de e-mail documentado como o valor de
dev (`.env:94-96`, inbox em http://localhost:8025) — **não implementa STARTTLS**.

Medido com a config exata do módulo contra o Mailhog:

```
FALHOU  | requireTLS + auth  | Error upgrading connection with STARTTLS: 500 Unrecognised command
OK      | sem TLS + auth     | 250 Ok: queued as ...@mailhog.example
OK      | sem TLS + sem auth | 250 Ok: queued as ...@mailhog.example
```

Só o `requireTLS` derruba; o Mailhog aceita AUTH numa boa. Ou seja: **o ambiente local nunca
conseguiu enviar e-mail nenhum**, por nenhum cenário — não é específico do convite. O
container `aira-mailhog` também estava parado, o que dava `ECONNREFUSED` antes mesmo do
STARTTLS.

## O que foi feito

1. **Mailhog de pé** — `docker start aira-mailhog` (1025/8025). O container existia, parado.
2. **Seed executado** — `npx prisma db seed` em `apps/api-app`. 32 → 33 cenários;
   `onboarding.invite.accept` agora existe com `deleted_at` nulo. O seed é só `upsert` e
   `createMany({ skipDuplicates })`, sem nenhum `deleteMany`/`TRUNCATE` — conferido antes de
   rodar, e não sobrescreveu as 96 mensagens já customizadas.
3. **`requireTLS` virou condicional** (`mailer.module.ts`). A decisão saiu para a função pura
   `buildSmtpTransportOptions`, testável sem subir nodemailer:

   ```ts
   const isLocalCapture = LOCAL_SMTP_HOSTS.includes(host.trim().toLowerCase());
   return { host, port, secure: false, requireTLS: !isLocalCapture, auth: { user, pass } };
   ```

   Só `localhost`/`127.0.0.1`/`::1`/`mailhog` dispensam TLS — ali o tráfego não sai da
   máquina. **Qualquer host remoto continua exigindo STARTTLS**, incluindo o SES de
   dev/homolog/prod; host desconhecido é tratado como remoto, então o default é o seguro.

## Verificação

- **End-to-end pelo caminho real**: bootstrap idêntico ao `main.ts` (`loadSecretIntoEnv` →
  `AppModule` → DI), `SendInvitationEmailService` resolvido do container e `send()` chamado
  para `henriques.pessoal+teste@gmail.com`. Não foi mock de nada: `GetMessageUseCase` leu o
  cenário do banco e o `SesMailerService` usou o transporter real.
  - Chegou no Mailhog, de `aira@mjv.com.br`, assunto **"Você foi convidado para a Cliente de
    Teste na Aira"**.
  - Variáveis substituídas: `{{nome_cliente}}` → "Cliente de Teste",
    `{{nome_quem_convidou}}` → "Lucas Henriques", `{{validade_dias}}` → 7.
  - Link de aceite: `http://localhost:5173/convite/<token>`.
  - Auditoria virou `E-mail de convite enviado | info | henriques.pessoal+teste@gmail.com`,
    no lugar do `warning` anterior.
- **Testes**: 9 novos em `mailer.module.spec.ts` (local dispensa TLS; SES e host desconhecido
  exigem; `localhost.exemplo.com` **não** é tratado como local). Gate nas suítes tocadas:
  **194 passed, 20 arquivos, 0 falhas** (mailer, invitation, email-template, customer-member).
- **Typecheck**: 134 erros, todos pré-existentes em specs não relacionadas. Baseline sem a
  mudança: 135. Zero erros novos, nenhum em `mailer/`.

## Não feito / pendências

- **O convite antigo de `henriques.pessoal@gmail.com` segue `pending` e sem e-mail entregue.**
  A correção não reenvia nada retroativamente — é preciso usar o reenvio na listagem de
  membros para gerar um token novo.
- **Não foi disparado pela UI** (login como `customer-admin` → botão Convidar). O que está
  provado é o caminho do servidor inteiro, do caso de uso ao SMTP. A API precisa ser
  **reiniciada** para carregar o `mailer.module.ts` novo.
- **Entrega real em caixa de e-mail** continua desligada em dev: o secret aponta para
  `localhost:1025`. Para o e-mail sair de verdade, `SES_SMTP_HOST=email-smtp.us-east-1.amazonaws.com`
  e `SES_SMTP_PORT=587` (com a conta SES fora do sandbox, ou remetente e destinatário
  verificados). Com o host remoto, `requireTLS` volta a `true` sozinho.
- **B1 vai acontecer de novo** em qualquer banco onde o seed não rode após um cenário novo
  (homolog/prod inclusive). O `scenario-catalog.spec.ts` trava a consistência
  catálogo↔defaults **no código** (15 testes passando), mas nada verifica se o banco do
  ambiente recebeu a linha. Fechar isso de verdade pede o seed de cenários no deploy, ou um
  healthcheck que compare `email_scenarios` com `SCENARIO_DEFAULTS` — não feito aqui.
