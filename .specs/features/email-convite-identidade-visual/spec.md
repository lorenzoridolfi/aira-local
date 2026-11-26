# E-mail de convite na identidade visual da Aira — Specification

> **Branch:** `feat/invite` · **Data:** 2026-09-16
> **Depende de:** `D-CLA-01` (convite com token de aceite — concluído)
> **Cenário afetado:** `onboarding.invite.accept`

---

## Problem Statement

A plataforma tem uma identidade visual de e-mail definida e versionada — fundo `#F4F1EC`, card
520px, hero com gradiente, logo Aira, corpo centrado, CTA roxo, rodapé `aira · MJV Tecnologia`.
Ela existe em **dois artefatos que não enviam e-mail nenhum**:

| Artefato | O que é | Quem consome |
|---|---|---|
| `apps/web/email/welcome.html` | HTML de e-mail completo, table-based, com VML pra Outlook | **ninguém** — nenhum código referencia o arquivo |
| `apps/web/src/features/settings/components/invite-template/TemplatePreview.tsx` | Preview React da mesma casca (é exatamente a imagem de referência) | tela `/settings/email-templates` |

O e-mail de convite que **realmente sai** não usa nem um nem outro. `SendInvitationEmailService`
busca o cenário `onboarding.invite.accept` e entrega `bodyHtml` cru ao SES
(`ses-mailer.service.ts:27` → `transporter.sendMail({ html: bodyHtml })`). Esse `bodyHtml` é o
default em código (`scenario-defaults.ts:112-125`): header roxo sólido `#6C2BD9`, `h1` branco,
Inter/Arial, card branco com borda `#e8e8f0`. É o layout **anterior** à identidade atual.

Resultado: quem é convidado recebe um e-mail que não se parece com a Aira que a tela promete.

---

## Goals

- [ ] O e-mail de convite enviado é visualmente idêntico à referência (`TemplatePreview` / `welcome.html`)
- [ ] A casca vira **uma função de backend reutilizável**, não HTML duplicado em default de cenário
- [ ] Nenhum `{{variavel}}` cru chega ao destinatário — nem no corpo, nem na saudação, nem no título
- [ ] O e-mail continua legível quando o cliente bloqueia imagens remotas
- [ ] Um override em formato de documento **nunca** produz e-mail quebrado, hoje ou depois

---

## Out of Scope

| Item | Motivo |
|---|---|
| Qualquer mudança no que o mjv-admin pode configurar pela tela | **Esta entrega é só o layout do e-mail enviado.** A superfície de configuração fica como está e será tratada depois, em entrega própria |
| Persistir `greeting`/`title` em `email_messages` | **D-ECI-05**: são constantes de cenário em código. Sem migration, sem mudança de API |
| Migrar `provision-customer-admin`, convite MJV e reset de senha para a casca | **D-ECI-06**: a casca nasce reutilizável, mas esta entrega troca **só** `SendInvitationEmailService` |
| Migration para limpar overrides de `onboarding.invite.accept` em `email_messages` | **D-ECI-07**: o guard em runtime cobre o caso, e cobre também os overrides criados **depois** do deploy — coisa que migration nenhuma faz |
| Validar o formato de `bodyHtml` na escrita (`UpsertMessageSchema`) | Follow-up. É a correção de causa raiz e protegeria os 30+ cenários de uma vez, mas muda o que o endpoint aceita. Registrado em Follow-ups |
| Validade do convite configurável | `INVITATION_TTL_DAYS = 7` segue constante de domínio. `{{validade_dias}}` já lê dela |
| Bloco de senha temporária no convite | **D-ECI-03**: o convite por link de aceite não tem senha — o convidado a define na tela de aceite (D7) |
| Localização `en` / `es` da casca | O envio é `locale: 'pt-BR'` cravado (`send-invitation-email.service.ts:52`). Os defaults `en`/`es` continuam existindo e passam pela mesma casca quando/se o envio virar multi-locale |
| Dark mode "de verdade" (`@media prefers-color-scheme`) | Suporte inconsistente entre clientes. A casca declara `color-scheme: light` e paleta explícita pra não ser invertida à força |

---

## Decisões

### D-ECI-01 — A casca é uma função pura no backend, não um default de cenário

Nasce `renderEmailShell(input): string` em
`apps/api-app/src/application/email-template/email-shell.ts`.

**Por que em `application/` e não em `infrastructure/mailer/`:** ela é irmã de
`scenario-defaults.ts` — ambas moldam conteúdo, nenhuma conhece SES, nodemailer ou NestJS. O mailer
continua burro: recebe `bodyHtml` pronto e envia. Manter a casca fora do adapter também é o que
permite testá-la sem mock de transporter.

**Assinatura:**

```ts
export interface EmailShellCredential {
  label: string;   // "Senha temporária · expira em 7d"
  value: string;   // "Aira-9fn7kv-2026"
}

export interface EmailShellInput {
  preheader: string;      // texto oculto do preview da inbox
  greeting: string;       // "Olá," | "Olá, Bruno Lima"
  title: string;          // "Você foi convidado para a Itaú"
  bodyHtml: string;       // FRAGMENTO — <p>…</p>
  ctaLabel: string;       // "" = e-mail informativo, sem botão
  ctaHref: string;
  credential?: EmailShellCredential | null;  // null = bloco não renderiza
  footerTenant: string;   // canto direito do rodapé
  footerNote: string;     // disclaimer do rodapé
}

export function renderEmailShell(input: EmailShellInput): string;
```

Todo slot é opcional por ausência, não por flag: `ctaLabel: ''` não renderiza botão nem link de
fallback; `credential: null` não renderiza o ticket tracejado.

### D-ECI-02 — `bodyHtml` de `onboarding.invite.accept` vira fragmento

O default em `scenario-defaults.ts` deixa de ser `<div style="…">…</div>` e passa a ser
`<p>…</p><p>…</p>`.

**Motivo técnico, direto:** a casca embrulha o `bodyHtml`. Deixar um documento HTML completo ali
produziria documento dentro de documento — `<div>` de layout com header roxo aninhado no card da
identidade nova. O fragmento é o formato que a casca consome, e é o mesmo formato do resto do
catálogo (`seed.ts:344+`).

### D-ECI-03 — O convite não tem bloco de credencial

A referência mostra o ticket tracejado com senha temporária porque ela retrata o convite de
**admin provisionado**. No convite por link de aceite não existe senha: o convidado a cria na tela
de aceite. O slot existe na casca (para reuso futuro), mas o convite passa `credential: null`.

O acesso já está coberto duas vezes — botão **Aceitar convite** e o link de fallback em monoespaçado
logo abaixo, que a referência também tem.

### D-ECI-04 — Assets remotos com fallback tipográfico obrigatório

A casca precisa de duas imagens: o gradiente do hero e o logo.

| Asset | Origem | Destino |
|---|---|---|
| `welcome-header.jpg` | já existe em `apps/web/public/assets/` | reusar |
| `aira-logo-email.png` | gerar de `apps/web/packages/aira-design-tokens/assets/aira-logo-full.svg` | `apps/web/public/assets/` |

**PNG, não SVG.** O `welcome.html` aponta pra `aira-logo.svg` — arquivo que **não existe** no
`public/assets` (404 hoje) e que o Gmail não renderiza mesmo se existisse. Exportar em @2x
(240×90, servido a 120×45 — o viewBox é 2.66:1) com fundo transparente.

**Fallback não é opcional.** Clientes bloqueiam imagem remota por padrão. Então:

- o `<img>` do logo leva `alt="aira"` estilizado (mesma família, `font-weight:600`, `font-size:26px`,
  cor `#0F0F0F`) — com imagem bloqueada, lê-se "aira" no lugar certo;
- o hero leva `bgcolor` sólido de fallback, e **todo** texto sobreposto tem cor explícita que
  contrasta tanto no gradiente quanto no fallback;
- Outlook recebe o `v:rect` / `v:fill type="frame"` que o `welcome.html` já traz.

**URL base:** nova env opcional `EMAIL_ASSETS_BASE_URL`, com fallback para `APP_PUBLIC_URL`.

> ⚠️ `APP_PUBLIC_URL` tem default `http://localhost:5173` (`env.ts:50`) e o boot **não falha** sem
> ela — risco já registrado em STATE.md. Com a casca, esse default deixa de quebrar só o link e
> passa a quebrar também as imagens. A env virar obrigatória em homolog/prod continua sendo todo
> aberto; esta spec não o fecha, apenas o agrava e o repete.

### D-ECI-05 — `greeting` e `title` são constantes de cenário, em código

A casca tem dois slots que o storage não tem: `email_messages` guarda só
`subject` / `bodyHtml` / `ctaLabel`.

`ScenarioDefaultContent` ganha `greeting?: string` e `title?: string` — **em código**, sem coluna
nova e sem migration:

```ts
export interface ScenarioDefaultContent {
  subject: string;
  bodyHtml: string;
  ctaLabel: string;
  greeting?: string;   // novo
  title?: string;      // novo
}
```

`GetMessageUseCase` passa a devolvê-los sempre a partir do default — não há coluna de onde outra
origem os traria. Cenário não migrado devolve string vazia, nunca `undefined`: quem consome
concatena o valor dentro de HTML, e `undefined` viraria a palavra "undefined" no e-mail.

> ⚠️ **A API muda de forma aditiva.** `EmailMessagesController.get` devolve o `GetMessageOutput`
> direto, então `GET /admin/email-messages` passa a trazer `greeting` e `title` no corpo da
> resposta. É retrocompatível — o consumidor atual (`use-email-templates.ts`) lê campo a campo e
> ignora o resto — mas não é "zero mudança de API", como uma versão anterior desta decisão dizia.

Valores para `onboarding.invite.accept` / `pt-BR`:

| Slot | Valor |
|---|---|
| `greeting` | `Olá,` — sem nome: no convite ninguém sabe o nome do convidado (D7) |
| `title` | `Você foi convidado para a {{nome_cliente}}` |

### D-ECI-06 — Reutilizável, mas aplicada só ao convite

`renderEmailShell` nasce genérica. Esta entrega troca **apenas** `SendInvitationEmailService`.
Os demais e-mails seguem no layout antigo até serem migrados.

**Custo aceito:** identidade dupla enquanto durar.

### D-ECI-07 — Guard em runtime, não migration nem premissa

A casca embrulha o `bodyHtml`. Se a linha salva em `email_messages` contiver um documento HTML
completo em vez de um fragmento, o resultado é documento dentro de documento.

**Por que não resolver por premissa + migration.** `UpsertMessageSchema` valida `bodyHtml` como
`z.string().min(1)` (`dto/upsert-message.dto.ts`) — nenhuma restrição de formato. O
`PUT /admin/email-messages` está no ar e aceita um documento inteiro de qualquer mjv-admin. Então
o risco **não é pontual**: uma verificação que der zero linha hoje não impede alguém de salvar
amanhã. Migration limpa o passado e não protege o futuro.

**Decisão.** `SendInvitationEmailService` checa o corpo antes de montar:

```
corpo parece documento (contém `<html`, `<body`, `<head`, ou abre com `<div` carregando `style=`)
  → usa o fragmento default do código
  → grava InternalAudit severity 'warning': override ignorado por formato inválido
senão
  → usa o corpo como veio
```

Três propriedades que sustentam a escolha:

- **cobre o contínuo**, não só o instantâneo;
- **falha visível** — hoje o modo de falha é silencioso (e-mail feio, ninguém sabe). A auditoria
  cai na mesma trilha que já registra `Falha no envio de convite`, que é onde alguém olha;
- **não descarta edição legítima** — só o corpo em forma de documento cai no fallback; fragmento
  salvo pelo Tiptap segue sendo usado.

**O que o guard NÃO resolve:** a causa raiz continua sendo o schema de escrita permissivo. A
correção estrutural é validar formato no `UpsertMessageSchema`, o que protegeria todos os
cenários. Fora do escopo desta entrega — ver Follow-ups.

### D-ECI-08 — Cor do CTA vem do token, convertida uma vez

A referência (o preview) usa o `Button` do DS, cujo `--primary` é
`oklch(62.35% 0.200 296.5)` (`tailwind-preset.css:133`). O `welcome.html` usa `#7B2CBF` — **não é
a mesma cor**, é anterior ao token.

Nenhum cliente de e-mail suporta `oklch`. Então: converter `oklch(62.35% 0.200 296.5)` → hex sRGB
**uma vez**, na implementação, e fixar o valor como constante nomeada na casca com o oklch de origem
em comentário. Não inventar o hex na spec.

---

## Arquitetura da solução

### Antes

```
SendInvitationEmailService
  └─ GetMessageUseCase → bodyHtml  (documento HTML inteiro, layout roxo antigo)
       └─ substituir {{...}}
            └─ mailer.sendWelcomeEmail({ html })
```

### Depois

```
SendInvitationEmailService
  ├─ GetMessageUseCase → { subject, bodyHtml (fragmento), ctaLabel, greeting, title }
  ├─ substituir {{...}} em subject, greeting, title, bodyHtml, ctaLabel
  └─ renderEmailShell({ greeting, title, bodyHtml, ctaLabel, ctaHref, credential: null, ... })
       └─ mailer.sendWelcomeEmail({ html })
```

O mailer não muda. A interface `IMailerService` não muda.

### Anatomia da casca (espelhando `welcome.html`)

| Região | Conteúdo | Origem |
|---|---|---|
| Preheader oculto | texto de preview da inbox | parâmetro |
| Hero (gradiente, ≥320px / 260px mobile) | saudação `14px #6B6B6B` → título `32px/1.05 600` → logo 45px | `greeting`, `title` |
| Corpo (max 480px, centrado) | fragmento HTML | `bodyHtml` |
| Ticket tracejado | `#FAFAF7`, borda dashed, mono | `credential` — **null no convite** |
| CTA | botão roxo 44px, `border-radius:6px`, VML pra Outlook | `ctaLabel` + `ctaHref` |
| Link de fallback | "Se o botão não funcionar…" + URL mono | `ctaHref` |
| Rodapé | `aira · MJV Tecnologia` (esq) · tenant (dir) + disclaimer | `footerTenant`, `footerNote` |

Restrições técnicas que a casca **deve** manter, todas já resolvidas no `welcome.html`:
tabelas com `role="presentation"`, estilo inline (sem classe dependente de `<style>`, exceto as
media queries mobile), `mso-` hacks no `<head>` condicional, `v:roundrect` no CTA,
`v:rect fill type="frame"` no hero, largura fixa 520px com `@media (max-width:480px)`.

### Interpolação

`{{nome_cliente}}`, `{{nome_quem_convidou}}`, `{{link_aceite}}`, `{{validade_dias}}` passam a ser
substituídos em **cinco** campos (hoje são dois: `subject` e `bodyHtml`).

A substituição acontece **antes** da casca — a casca recebe texto final e nunca vê `{{`. Isso
mantém `renderEmailShell` ignorante sobre variáveis e testável isoladamente.

---

## User Stories

### P1: O convidado recebe o e-mail na identidade da Aira ⭐ MVP

**User Story**: Como pessoa convidada, quero que o e-mail de convite se pareça com a plataforma que
estou sendo convidada a usar, para confiar que ele é legítimo.

**Why P1**: É a entrega. Um convite com layout divergente lê como phishing.

**Acceptance Criteria**:

1. WHEN um convite é enviado THEN o HTML SHALL conter o wrapper `#F4F1EC`, o card de 520px, o hero
   com `welcome-header.jpg`, o CTA na cor do token e o rodapé `aira · MJV Tecnologia`
2. WHEN o e-mail é renderizado THEN o hero SHALL exibir, nessa ordem, saudação → título → logo
3. WHEN o convite é o de link de aceite THEN o bloco de credencial tracejado SHALL estar **ausente**
4. WHEN o cliente de e-mail bloqueia imagens THEN o texto `aira` SHALL aparecer via `alt` estilizado
   e todo texto do hero SHALL permanecer legível sobre o `bgcolor` de fallback
5. WHEN o e-mail abre no Outlook desktop THEN o CTA SHALL renderizar como botão (VML), não como link
6. WHEN o HTML final é inspecionado THEN ele SHALL NOT conter `<div style="background:#6C2BD9"` nem
   qualquer resquício do layout antigo
7. WHEN o `bodyHtml` armazenado é um documento HTML completo THEN o sistema SHALL usar o fragmento
   default e SHALL gravar auditoria `warning`, sem aninhar documentos
8. WHEN o `bodyHtml` armazenado é um fragmento THEN ele SHALL ser usado sem alteração

**Independent Test**: disparar um convite com o SES apontado para um inbox de teste (ou capturar o
`bodyHtml` no spec) e comparar lado a lado com `apps/web/email/welcome.html` aberto no navegador.

---

### P1: Nenhuma variável crua vaza para o destinatário ⭐ MVP

**User Story**: Como pessoa convidada, quero ler frases completas, não `{{nome_cliente}}`.

**Why P1**: A casca introduz dois campos novos (`greeting`, `title`) que contêm variáveis. Se a
substituição não os cobrir, o título do e-mail sai literalmente
`Você foi convidado para a {{nome_cliente}}`.

**Acceptance Criteria**:

1. WHEN o e-mail é montado THEN `subject`, `greeting`, `title`, `bodyHtml` e `ctaLabel` SHALL passar
   pela mesma função de substituição
2. WHEN `invitedBy` é `null` THEN o fallback `A administração da sua organização` SHALL ser usado
   (comportamento atual, preservado)
3. WHEN o HTML final é inspecionado THEN ele SHALL NOT conter a sequência `{{`
4. WHEN o nome do cliente contém `<`, `>` ou aspas THEN o valor SHALL ser escapado antes de entrar
   no HTML

**Independent Test**: `expect(htmlFinal).not.toContain('{{')` — o spec atual já faz isso para o
corpo (`send-invitation-email.service.spec.ts:64`); estender ao HTML completo.

---

### P2: A casca serve os próximos e-mails sem reescrita

**User Story**: Como dev, quero migrar o próximo e-mail chamando uma função, não copiando 180 linhas
de HTML.

**Why P2**: Não bloqueia a entrega, mas é o que evita a terceira cópia da casca no repo.

**Acceptance Criteria**:

1. WHEN `credential` é fornecido THEN o ticket tracejado SHALL renderizar com label e valor
2. WHEN `ctaLabel` é string vazia THEN nem o botão nem o link de fallback SHALL renderizar
3. WHEN `renderEmailShell` é chamada THEN ela SHALL NOT importar nada de NestJS, Prisma ou do mailer

**Independent Test**: `email-shell.spec.ts` cobre as três combinações sem instanciar módulo Nest.

---

## Edge Cases

| Condição | Comportamento esperado |
|---|---|
| `bodyHtml` vazio | Casca renderiza com corpo vazio; hero, CTA e rodapé intactos — não lança |
| `customerName` vazio / nulo | Rodapé e título usam o fallback já existente (`'sua organização'`, `manage-invitations.usecase.ts:113`) |
| `ctaHref` com barra dupla | `buildAcceptLink` já normaliza (`replace(/\/+$/, '')`) — teste existente preservado |
| `EMAIL_ASSETS_BASE_URL` ausente | Cai em `APP_PUBLIC_URL`; se este também for o default local, as imagens quebram e o **fallback tipográfico sustenta o e-mail** |
| Nome do tenant muito longo no rodapé | Rodapé é table de 2 colunas com `align` oposto; nome longo quebra linha, não estoura o card |
| `title` com aspas ou `<` vindo do nome do tenant | Interpolação SHALL escapar HTML nos valores substituídos |
| Override do cenário salvo em formato de documento | **D-ECI-07**: guard descarta o override, usa o fragmento default e audita `warning` — nunca gera documento aninhado |
| Override salvo como fragmento legítimo | Usado normalmente, embrulhado pela casca — o guard não dispara |

> O sexto item é o único **defeito de segurança** que a mudança introduz: hoje `{{nome_cliente}}`
> cai dentro de `<p>`; com a casca ele passa a cair também dentro de atributos e de um `<h1>`.
> Escapar na substituição é requisito, não melhoria.

---

## Requirement Traceability

| ID | Story | Onde | Status |
|---|---|---|---|
| ECI-01 | P1 identidade | `application/email-template/email-shell.ts` — nova função `renderEmailShell` | Pending |
| ECI-02 | P1 identidade | `application/email-template/scenario-defaults.ts` — `onboarding.invite.accept` vira fragmento + `greeting`/`title` | Pending |
| ECI-03 | P1 identidade | `application/invitation/send-invitation-email.service.ts` — passa a chamar a casca | Pending |
| ECI-04 | P1 variáveis | Substituição estendida a 5 campos + escape de HTML nos valores | Pending |
| ECI-05 | P1 identidade | `apps/web/public/assets/aira-logo-email.png` gerado do SVG do DS | Pending |
| ECI-06 | P1 identidade | `config/env.ts` — `EMAIL_ASSETS_BASE_URL` opcional com fallback | Pending |
| ECI-07 | P1 identidade | `get-message.usecase.ts` — output ganha `greeting`/`title`, vindos do default | Pending |
| ECI-08 | P2 reuso | `email-shell.spec.ts` — slots opcionais, zero dependência de framework | Pending |
| ECI-09 | P1 identidade | `send-invitation-email.service.spec.ts` atualizado (corpo agora é HTML completo) | Pending |
| ECI-10 | P1 identidade | `apps/web/email/welcome.html` alinhado à casca (logo PNG, cor do CTA do token) | Pending |
| ECI-11 | P1 identidade | Guard de corpo em formato de documento + auditoria `warning` (D-ECI-07) | Pending |

**Cobertura:** 11 requisitos · 11 mapeados.

---

## Arquivos tocados

### `apps/api-app` (núcleo da entrega)

| Arquivo | Mudança |
|---|---|
| `src/application/email-template/email-shell.ts` | **novo** — a casca |
| `src/application/email-template/__tests__/email-shell.spec.ts` | **novo** |
| `src/application/email-template/scenario-defaults.ts` | `onboarding.invite.accept` pt-BR vira fragmento; `+greeting`, `+title` no tipo |
| `src/application/email-template/get-message.usecase.ts` | output ganha `greeting`/`title` |
| `src/application/email-template/index.ts` | exportar `renderEmailShell` |
| `src/application/invitation/send-invitation-email.service.ts` | monta via casca; substituição em 5 campos + escape |
| `src/application/invitation/__tests__/send-invitation-email.service.spec.ts` | asserts adaptados ao HTML completo |
| `src/config/env.ts` | `EMAIL_ASSETS_BASE_URL` opcional |

**Sem migration.** Nenhuma tabela, coluna ou contrato de API muda.

### `apps/web` (só assets e referência)

| Arquivo | Mudança |
|---|---|
| `public/assets/aira-logo-email.png` | **novo** — export PNG @2x do logo do DS |
| `email/welcome.html` | logo `.svg` → `.png`, CTA na cor do token — volta a ser referência fiel |

> Implementação em `apps/web` segue o skill **`aira-front`** (portão de verificação manual).
> `TemplatePreview.tsx` **não** é alterado — ele já é a referência correta.

---

## Verificação

O guard de D-ECI-07 dispensa checagem prévia de banco — ele trata o caso em runtime, em qualquer
ambiente e a qualquer momento. A consulta abaixo continua útil como **diagnóstico**, não como
pré-requisito:

```sql
SELECT scenario_id, locale FROM email_messages WHERE scenario_id = 'onboarding.invite.accept';
```

Se retornar linha, o guard vai registrar auditoria `warning` no primeiro envio — sinal de que
alguém salvou um corpo em formato inválido e a copy customizada está sendo ignorada.

---

## Success Criteria

- [ ] E-mail de convite recebido em Gmail web, Gmail Android e Outlook desktop com a identidade íntegra
- [ ] Com imagens bloqueadas, o e-mail continua compreensível e com "aira" visível
- [ ] Nenhuma ocorrência de `{{` no HTML enviado
- [ ] Nenhum resquício do layout `#6C2BD9` no HTML enviado
- [ ] Com override em formato de documento no banco, o e-mail sai íntegro e a auditoria registra
- [ ] `pnpm --filter api-app test` verde, incluindo os specs novos
- [ ] Migrar o próximo e-mail para a casca custa uma chamada de função

---

## Premissas assumidas

| # | Premissa | Origem |
|---|---|---|
| 1 | O título do e-mail **não** precisa ser configurável — fica em código | Decidido: fora do escopo desta entrega |
| 2 | Assets de e-mail são servidos pelo front, via `EMAIL_ASSETS_BASE_URL` → `APP_PUBLIC_URL` | Decidido: não há CDN/bucket próprio a usar |

> A entrega **não depende** de nenhuma premissa sobre o estado de `email_messages`: o guard de
> D-ECI-07 trata qualquer conteúdo encontrado ali.

---

## Follow-ups

| Item | Por quê |
|---|---|
| Validar formato de `bodyHtml` em `UpsertMessageSchema` | Causa raiz do problema que D-ECI-07 contorna. Hoje o schema é `z.string().min(1)` e aceita documento HTML inteiro em **qualquer** cenário. O guard protege só o convite |
| Migrar os demais e-mails para a casca | D-ECI-06 — enquanto não acontecer, há duas identidades visuais no produto |
| `onboarding.invite.mjv-member` (hífen) vs `mjv_member` (underscore) | Dívida pré-existente documentada em `__tests__/scenario-catalog.spec.ts`: o e-mail de convite a consultor MJV **nunca** é enviado. Fora do escopo, mas vizinho |
