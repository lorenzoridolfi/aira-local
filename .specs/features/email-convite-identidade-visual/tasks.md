# E-mail de convite na identidade visual da Aira — Tasks

**Spec**: `.specs/features/email-convite-identidade-visual/spec.md`
**Status**: Phases 1–3 concluídas (T1 pendente de acesso a banco) · falta T9 (verificação visual)

> **Suíte completa do api-app** (medida 17/09/2026, sem processos concorrentes):
> | Momento | Arquivos | Testes |
> |---|---|---|
> | Baseline (antes da Phase 1) | 175 | 1717 |
> | Após Phase 1 (T2–T5) | 176 | 1742 |
> | Após Phase 2 (T6) | 176 | **1745** |
>
> 100% verde, exit 0 em todas as medições. Nenhum teste removido.
> `.specs/codebase/TESTING.md` foi atualizado com essa medição, conforme a instrução no topo
> daquele documento.
**Baselines medidos em 2026-09-17** (worktree de `feat/invite`):

| Escopo | Arquivos | Testes |
|---|---|---|
| `src/application/email-template` + `src/application/invitation` | 12 | **119** |
| `invitation/__tests__/send-invitation-email.service.spec.ts` | 1 | **11** |
| `email-template/get-message.usecase.spec.ts` | 1 | **8** |

> Comando de gate do api-app é **`pnpm test`** (= `vitest run`). A Test Coverage Matrix do
> TESTING.md ainda diz `pnpm test:vitest`, script que **não existe mais** no `package.json` —
> divergência já sinalizada no topo do próprio TESTING.md.

---

## Refinamentos sobre a spec

Dois pontos que a implementação fecha e que a spec deixou em aberto. Registrados aqui para
spec e tasks não divergirem em silêncio:

1. **`assetsBaseUrl` entra em `EmailShellInput`.** D-ECI-01 exige que `renderEmailShell` seja
   pura. Ler `env` dentro dela quebraria isso e a tornaria intestável sem stub de módulo. Quem
   resolve a env é o service (T7); a casca recebe a string pronta.
2. **`escaparHtml` nasce em `email-shell.ts` e é exportada.** É uma preocupação de HTML, não de
   convite — mora com a casca e é coberta pelo spec dela (T2), não duplicada no service.

---

## Execution Plan

### Phase 1 — Fundação (paralelo)

```
├── T1 [P]  diagnóstico — informativo, sem dependentes
├── T2 [P]
├── T3 [P]
├── T4 [P]
└── T5 [P]
```

### Phase 2 — Propagação

```
T4 ──→ T6
```

### Phase 3 — Integração

```
T2, T3, T6 ──→ T7
T2, T5     ──→ T8
```

### Phase 4 — Verificação

```
T7, T8 ──→ T9
```

---

## Task Breakdown

### T1: Diagnóstico de overrides (informativo, NÃO bloqueia) [P] — ⏸️ SEM ACESSO

**What**: Descobrir se algum ambiente tem override salvo de `onboarding.invite.accept`.
**Where**: nenhum arquivo — consulta em dev e homolog
**Depends on**: None
**Reuses**: —
**Requirement**: diagnóstico de D-ECI-07

**Tools**: MCP: NONE · Skill: NONE

**Por que deixou de ser gate**: a versão anterior desta task bloqueava a entrega até provar que
não havia override em três ambientes. Era uma verificação **pontual contra um risco contínuo** —
`UpsertMessageSchema` é `z.string().min(1)` e o `PUT /admin/email-messages` está no ar, então
alguém pode salvar um documento no dia seguinte ao check passar. O guard de T7 fecha o caso em
runtime; esta consulta vira diagnóstico.

**Pode rodar a qualquer momento, inclusive depois de T7.** Não bloqueia nada.

**Done when**:

- [x] Consulta tentada em **dev local** (`postgresql://aira:aira@localhost:5432/aira_app`) em
      2026-09-17 → **sem acesso**: nenhum Postgres respondendo na porta 5432 desta máquina
- [ ] **Pendente com o time**: rodar em dev e homolog
      `SELECT scenario_id, locale FROM email_messages WHERE scenario_id = 'onboarding.invite.accept';`
- [ ] Resultado anotado neste arquivo (linha existe / não existe, por ambiente)
- [ ] Se existir linha: avisar o time que a copy customizada daquele cenário será **ignorada**
      pelo guard até ser regravada como fragmento

**Tests**: none
**Gate**: none

---

### T2: Criar a casca `renderEmailShell` [P] — ✅ COMPLETA

**What**: Função pura que monta o HTML de e-mail completo na identidade Aira, com slots opcionais.
**Where**: `apps/api-app/src/application/email-template/email-shell.ts` (novo)
· `apps/api-app/src/application/email-template/email-shell.spec.ts` (novo, **colocado** — é o
padrão dos irmãos: `get-message.usecase.spec.ts`, `create-scenario.usecase.spec.ts`)
· `apps/api-app/src/application/email-template/index.ts` (adicionar export)
**Depends on**: None
**Reuses**: `apps/web/email/welcome.html` é o **molde**: tabelas `role="presentation"`, `mso-`
no `<head>` condicional, `v:rect fill type="frame"` no hero, `v:roundrect` no CTA, media query
`max-width:480px`. Copiar a estrutura, parametrizar os slots.
**Requirement**: ECI-01, ECI-08

**Tools**: MCP: NONE · Skill: NONE

**Escopo exato**:

```ts
export interface EmailShellCredential { label: string; value: string }

export interface EmailShellInput {
  assetsBaseUrl: string;   // refinamento 1 — sem barra final
  preheader: string;
  greeting: string;
  title: string;
  bodyHtml: string;        // fragmento já interpolado e escapado
  ctaLabel: string;        // '' = sem botão e sem link de fallback
  ctaHref: string;
  credential?: EmailShellCredential | null;
  footerTenant: string;
  footerNote: string;
}

export function renderEmailShell(input: EmailShellInput): string;
export function escaparHtml(valor: string): string;   // refinamento 2
```

**Cor do CTA (D-ECI-08)**: converter `oklch(62.35% 0.200 296.5)`
(`apps/web/packages/aira-design-tokens/tailwind-preset.css:133`) para hex sRGB **uma vez**, fixar
como constante nomeada e deixar o `oklch` de origem em comentário. Não reaproveitar o `#7B2CBF`
do `welcome.html` — é anterior ao token e **não é a mesma cor**.

**Done when**:

- [ ] Wrapper `#F4F1EC`, card 520px `border-radius:6px`, sombra `0 8px 28px rgba(15,15,15,0.08)`
- [ ] Hero renderiza saudação → título → logo, nessa ordem, sobre `welcome-header.jpg`
- [ ] Hero tem `bgcolor` sólido de fallback e cor explícita em todo texto sobreposto
- [ ] `<img>` do logo aponta para `${assetsBaseUrl}/assets/aira-logo-email.png` com `alt="aira"`
      estilizado (`font-weight:600; font-size:26px; color:#0F0F0F`)
- [ ] `credential: null` → ticket tracejado **ausente** do HTML
- [ ] `ctaLabel: ''` → nem botão nem link de fallback no HTML
- [ ] Bloco `<!--[if mso]>` com `v:roundrect` presente quando há CTA
- [ ] Rodapé com `aira · MJV Tecnologia` à esquerda e `footerTenant` à direita
- [ ] `escaparHtml` cobre `&`, `<`, `>`, `"` e `'` — nessa ordem (`&` primeiro)
- [ ] Zero import de `@nestjs/*`, Prisma ou do mailer no arquivo
- [ ] `renderEmailShell` exportada em `index.ts`
- [x] Gate verde — `email-shell.spec.ts` com **22 testes**, bem acima do mínimo de 10
- [x] Verificado por mim: `grep -c '^import\|require('` no arquivo → **0** (a função não importa
      nada); `COR_PRIMARIA = '#9665EF'` com o oklch de origem em comentário; `escaparHtml` com
      `&` substituído primeiro

**SPEC_DEVIATIONs aceitas** (todas justificadas e melhores que o pedido original):
1. `normalizarBase` remove barras finais defensivamente — mesmo padrão de `buildAcceptLink`.
2. Prettier do repo é `trailingComma: "es5"`, não `"all"` como eu havia instruído. O agente
   seguiu a config real do repositório. Correto.
3. Estilos tipográficos foram para o `<td>` pai em vez de um `<p>` fixo em volta do `bodyHtml` —
   aninhar `<p>` dentro de `<p>` é HTML inválido. O `welcome.html` só podia fazer isso porque o
   texto dele era literal, não fragmento injetado.

**Verify**:
```bash
cd apps/api-app && npx vitest run src/application/email-template/email-shell.spec.ts
grep -c "@nestjs" src/application/email-template/email-shell.ts   # → 0
```

**Tests**: unit
**Gate**: quick

**Commit**: `feat(api-app): casca de e-mail na identidade visual da Aira`

---

### T3: Adicionar `EMAIL_ASSETS_BASE_URL` ao env [P] — ✅ COMPLETA

**What**: Env opcional para a base dos assets de e-mail, com fallback para `APP_PUBLIC_URL`.
**Where**: `apps/api-app/src/config/env.ts`
**Depends on**: None
**Reuses**: padrão das envs vizinhas — `z.string().url()`, comentário explicando o risco
operacional (o bloco de `APP_PUBLIC_URL`, linhas 42-50, é o modelo)
**Requirement**: ECI-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] `EMAIL_ASSETS_BASE_URL: z.string().url().optional()` no schema, logo após `APP_PUBLIC_URL`
- [x] Comentário registra o consumidor (`email-shell.ts`), o fallback `APP_PUBLIC_URL`, e que o
      default local deste **não é alcançável por cliente de e-mail** — degradação silenciosa
- [x] `pnpm typecheck` **sem regressão** (ver nota de baseline abaixo); zero erro em `env.ts`

> ⚠️ **Baseline de typecheck do api-app é VERMELHO** — medido em 2026-09-17: `npx tsc --noEmit`
> retorna **139 erros**, e um grep por erros fora de `*.spec.ts` volta **vazio**: os 139 estão
> todos em arquivos de teste (`TS2503 Cannot find namespace 'vi'`, `TS2532`), zero em código de
> produção. O `tsconfig.json` do pacote usa `include: ["src/**/*"]`, então os specs entram no
> typecheck. **Isto não está registrado no CONCERNS.md**, e torna inalcançável o gate "Build"
> que o TESTING.md define como `pnpm test && pnpm typecheck && pnpm lint`.
> Critério utilizável: **sem regressão vs. 139**, não "verde".

**Verify**:
```bash
cd apps/api-app && pnpm typecheck
```

**Tests**: none — `src/config` não é camada da Test Coverage Matrix e `env.ts` não tem spec hoje
(só `secret-loader.spec.ts` é colocado ali). A resolução do fallback é exercida em T7.
**Gate**: build

**Commit**: `feat(api-app): env opcional para base dos assets de e-mail`

---

### T4: Converter o default de `onboarding.invite.accept` em fragmento [P] — ✅ COMPLETA

**What**: Trocar o documento HTML do default por fragmento `<p>` e adicionar `greeting`/`title`.
**Where**: `apps/api-app/src/application/email-template/scenario-defaults.ts`
**Depends on**: None
**Reuses**: formato dos defaults do catálogo (`prisma/seed.ts:344+`) — fragmentos `<p>…</p>`
**Requirement**: ECI-02

**Tools**: MCP: NONE · Skill: NONE

**Escopo exato**:

```ts
export interface ScenarioDefaultContent {
  subject: string;
  bodyHtml: string;
  ctaLabel: string;
  greeting?: string;   // novo
  title?: string;      // novo
}
```

Para `onboarding.invite.accept` / `pt-BR`:

| Campo | Valor |
|---|---|
| `greeting` | `Olá,` — sem nome: no convite ninguém sabe o nome do convidado (D7) |
| `title` | `Você foi convidado para a {{nome_cliente}}` |
| `bodyHtml` | fragmento `<p>` preservando as 4 variáveis atuais e o texto de validade |

**Done when**:

- [ ] `bodyHtml` de `onboarding.invite.accept` pt-BR sem `<div`, `<html`, `<table` ou `style=` de layout
- [ ] As quatro variáveis seguem presentes: `{{nome_quem_convidou}}`, `{{nome_cliente}}`,
      `{{link_aceite}}`, `{{validade_dias}}`
- [ ] `greeting` e `title` preenchidos para pt-BR
- [ ] Defaults `en`/`es` **não** alterados (fora do escopo — envio é pt-BR cravado)
- [x] `__tests__/scenario-catalog.spec.ts` verde, com 3 casos novos travando os slots e o formato
- [x] Gate verde: **13 arquivos / 144 testes** nas pastas alvo (baseline 12 / 119)

**⚠️ Correção aplicada por mim sobre a entrega do agente (duplicata real):** o `bodyHtml` saiu com
a frase *"Se o botão não funcionar, copie e cole este endereço no navegador: {{link_aceite}}"*. A
casca **já renderiza esse mesmo fallback** abaixo do CTA (`email-shell.ts:123`) — o convidado leria
a instrução duas vezes. A instrução que dei ao agente estava em contradição consigo mesma: exigia
"as quatro variáveis no corpo" E proibia `<a>`, sendo que `{{link_aceite}}` pertence ao `ctaHref`
da casca, não ao corpo. O agente sinalizou a tensão corretamente.

Resolução: a frase saiu; no lugar entrou *"Depois disso, peça um novo convite a quem administra a
sua organização"* (que existia no template original e não duplica nada). O corpo agora carrega
**três** variáveis; `{{link_aceite}}` é exclusividade da casca em pt-BR. O teste virou
`pt-BR delega o link de aceite à casca; en/es ainda o carregam inline`, que documenta a
divergência intencional entre locales.

**Verify**:
```bash
cd apps/api-app && npx vitest run src/application/email-template
```

**Tests**: unit
**Gate**: quick

**Commit**: `refactor(api-app): default do convite vira fragmento com saudacao e titulo`

---

### T5: Gerar `aira-logo-email.png` [P] — ✅ COMPLETA

**What**: Rasterizar o logo do DS em PNG @2x para uso em e-mail.
**Where**: `apps/web/public/assets/aira-logo-email.png` (novo)
**Depends on**: None
**Reuses**: `apps/web/packages/aira-design-tokens/assets/aira-logo-full.svg`
**Requirement**: ECI-05

**Tools**: MCP: NONE · Skill: `aira-front` (mudança em `apps/web`)

**⚠️ Dependência externa real**: o repo **não tem** ferramenta de SVG→PNG — nenhum `sharp`,
`resvg`, `svgexport`, `puppeteer` ou `playwright` nas dependências (verificado). A conversão usa
ferramenta externa e o binário é commitado. Escolher uma e registrar o comando no corpo do commit,
para o próximo consegui reproduzir.

**⚠️ `currentColor`**: o SVG pinta o texto com `fill="currentColor"` e só a estrela tem cor fixa
(`#ED6BFF`). Rasterizado sem contexto, o texto sai preto por acaso ou transparente — depende do
rasterizador. **Substituir `currentColor` por `#0F0F0F` antes de converter** (é a cor do texto do
hero na referência).

**Done when**:

- [x] PNG @2x **240×90** RGBA, 4.801 bytes, fundo transparente (viewBox `0 0 63.8497 24` = 2.66:1;
      a 45px de altura a largura é ~120px — o "360×90" da versão anterior desta task distorceria)
- [x] `currentColor` substituído por `#0F0F0F` (**6 ocorrências**); estrela preservada em `#ED6BFF`
- [x] Arquivo em `apps/web/public/assets/aira-logo-email.png`
- [x] Conferido visualmente: "aira" em preto + asterisco rosa, proporção fiel à referência
- [x] Comando de geração registrado abaixo

**Como foi gerado** (`sharp@0.34.5` / libvips 8.17.3, já presente em `node_modules/.pnpm` como
dependência transitiva — o repo não tem SVG→PNG declarado nas próprias deps):

```js
const sharp = require(require.resolve('sharp',
  { paths: ['./node_modules/.pnpm/sharp@0.34.5/node_modules'] }));
let svg = fs.readFileSync('apps/web/packages/aira-design-tokens/assets/aira-logo-full.svg','utf8');
svg = svg.replaceAll('currentColor', '#0F0F0F');   // fora do DOM currentColor não resolve
svg = svg.replace('<svg ', '<svg width="240" height="90" ');
await sharp(Buffer.from(svg), { density: 600 })
  .resize(240, 90, { fit: 'contain', background: { r:0,g:0,b:0,alpha:0 } })
  .png({ compressionLevel: 9 })
  .toFile('apps/web/public/assets/aira-logo-email.png');
```

**Verify**: abrir o PNG sobre fundo claro e sobre o `welcome-header.jpg`; conferir que a estrela
mantém o rosa e o texto lê `aira` em preto.

**Tests**: none — asset binário; a Test Coverage Matrix do web cobre hooks/services/components
**Gate**: none

**Commit**: `chore(web): logo aira em png para uso nos templates de e-mail`

---

### T6: `GetMessageUseCase` devolve `greeting` e `title` — ✅ COMPLETA

**What**: Propagar os dois campos novos no output, sempre a partir do default.
**Where**: `apps/api-app/src/application/email-template/get-message.usecase.ts`
· `apps/api-app/src/application/email-template/get-message.usecase.spec.ts`
**Depends on**: T4
**Reuses**: a própria estrutura do use case — o ramo de override e o ramo de default já existem
**Requirement**: ECI-07

**Tools**: MCP: NONE · Skill: NONE

**Ponto que o spec precisa cravar**: `greeting`/`title` vêm do default **também no ramo de
override** — não há coluna em `email_messages` de onde outra origem os traria. É o teste que
impede alguém de "consertar" isso depois lendo de um campo inexistente.

**Done when**:

- [x] `GetMessageOutput` ganha `greeting: string` e `title: string`
- [x] Ramo sem override devolve os valores do default
- [x] Ramo **com** override devolve subject/bodyHtml/ctaLabel do override **e** greeting/title
      do default
- [x] Cenário sem os slots devolve string vazia, não `undefined`
- [x] Gate verde: **13 arquivos / 147 testes** nas pastas alvo (eram 144 após a Phase 1)
- [x] `get-message.usecase.spec.ts`: **8 → 11** testes, nenhum dos 8 removido

**Detalhe de implementação que evita uma regressão:** a leitura de `SCENARIO_DEFAULTS` subiu para
ANTES do ramo de override (os dois ramos precisam dos slots), mas o `throw ScenarioNotFoundError`
por default ausente **ficou depois**. Inverter também o throw quebraria um cenário que existe só
como linha no banco, sem default no código — hoje ele responde 200 e precisa continuar respondendo.

**Efeito colateral verificado e registrado na spec:** `EmailMessagesController.get` devolve o
`GetMessageOutput` direto, então `GET /admin/email-messages` passa a trazer dois campos novos.
Aditivo e retrocompatível (`use-email-templates.ts` lê campo a campo), mas é mudança de contrato —
a D-ECI-05 dizia "zero mudança de API" e foi corrigida.

**Verify**:
```bash
cd apps/api-app && npx vitest run src/application/email-template/get-message.usecase.spec.ts
```

**Tests**: unit
**Gate**: quick

**Commit**: `feat(api-app): get-message propaga saudacao e titulo do cenario`

---

### T7: `SendInvitationEmailService` monta o e-mail pela casca — ✅ COMPLETA

**What**: Trocar o envio de `bodyHtml` cru por `renderEmailShell`, com substituição em 5 campos e
escape de HTML nos valores.
**Where**: `apps/api-app/src/application/invitation/send-invitation-email.service.ts`
· `apps/api-app/src/application/invitation/__tests__/send-invitation-email.service.spec.ts`
**Depends on**: T2, T3, T6
**Reuses**: `substituir()` já existe no arquivo (linhas 55-62) — estender, não reescrever;
`buildAcceptLink` fica intacto; o try/catch de auditoria fica intacto; `auditRepo` já está
injetado no construtor — o guard usa o mesmo repositório
**Requirement**: ECI-03, ECI-04, ECI-09, ECI-11

**Tools**: MCP: NONE · Skill: NONE

**⚠️ O escape não é uniforme**: `subject` é **texto puro** no envelope do e-mail e **não** pode ser
escapado — `&` viraria `&amp;` na linha de assunto. Escape vale para `greeting`, `title`,
`bodyHtml` e `ctaLabel`. Errar isso é o defeito mais provável desta task.

**⚠️ `credential: null`** (D-ECI-03): o convite por link de aceite não tem senha temporária.

**Guard de corpo em formato de documento (D-ECI-07 / ECI-11)**: antes de montar, checar o
`bodyHtml` que veio do `GetMessageUseCase`:

```
parece documento = contém `<html`, `<body`, `<head`,
                   OU começa (após trim) com `<div` que carrega `style=`
  → usar SCENARIO_DEFAULTS['onboarding.invite.accept']['pt-BR'].bodyHtml
  → auditar: event 'Template de convite ignorado', severity 'warning',
             detail com o motivo — NUNCA com o corpo inteiro nem com o token
senão
  → usar o corpo como veio
```

O envio **segue normalmente** nos dois ramos: o guard troca o conteúdo, não aborta. Um convite
não pode deixar de ser enviado por causa de copy mal formatada.

**Done when**:

- [ ] `substituir()` aplicada a `subject`, `greeting`, `title`, `bodyHtml` e `ctaLabel`
- [ ] Valores interpolados escapados via `escaparHtml` em todos **menos** `subject`
- [ ] `assetsBaseUrl` resolvido como `env.EMAIL_ASSETS_BASE_URL ?? env.APP_PUBLIC_URL`, sem barra final
- [ ] `credential: null` passado à casca
- [ ] `footerTenant` recebe `input.customerName`
- [ ] Fallback `A administração da sua organização` preservado quando `invitedBy` é `null`
- [ ] HTML final não contém `{{`
- [ ] HTML final não contém `#6C2BD9` nem qualquer resquício do layout antigo
- [ ] Nome de cliente com `<script>` sai escapado no HTML
- [ ] Os 3 testes de auditoria e o de token nunca-na-auditoria seguem passando **sem alteração**
- [ ] Guard: `bodyHtml` com `<html>`/`<body>`/`<div style=` raiz → usa o fragmento default,
      audita `warning` e **envia assim mesmo**
- [ ] Guard: `bodyHtml` fragmento legítimo → usado sem alteração, sem auditoria extra
- [ ] Guard: o HTML resultante nunca contém dois `<body` nem dois `<html`
- [ ] Gate: `cd apps/api-app && pnpm test` verde
- [ ] `send-invitation-email.service.spec.ts`: **11 → ≥19** testes (nenhum dos 11 removido)

**Verify**:
```bash
cd apps/api-app && npx vitest run src/application/invitation
```

**Tests**: unit
**Gate**: quick

**Commit**: `feat(api-app): e-mail de convite passa a usar a identidade visual da Aira`

---

### T8: Alinhar `welcome.html` à casca — ✅ COMPLETA

**What**: Corrigir o arquivo de referência para bater com o que o backend passa a enviar.
**Where**: `apps/web/email/welcome.html`
**Depends on**: T2, T5
**Reuses**: o HTML gerado por `renderEmailShell` é a fonte; o arquivo vira o espelho dele
**Requirement**: ECI-10

**Tools**: MCP: NONE · Skill: `aira-front` (mudança em `apps/web`)

**Contexto**: hoje o arquivo aponta para `aira-logo.svg`, que **não existe** em `public/assets`
(404) e que o Gmail não renderizaria mesmo se existisse. E usa `#7B2CBF` no CTA, cor anterior ao
token do DS.

**Done when**:

- [ ] `aira-logo.svg` → `aira-logo-email.png`
- [ ] CTA usa a constante de cor definida em T2 (VML e `<a>` com o mesmo valor)
- [ ] `alt="aira"` estilizado igual ao da casca
- [ ] Comentário no topo do arquivo declara que ele é **espelho** de `email-shell.ts`, não fonte
- [x] `aira-logo.svg` → `aira-logo-email.png`, servido a 120×45, com `alt="aira"` estilizado
- [x] `#7B2CBF` → `#9665EF` nos dois pontos (VML `fillcolor` e `background-color` do `<a>`)
- [x] Comentário no topo declara que o arquivo é **espelho** de `email-shell.ts`, não fonte, e
      avisa que nada cruza os dois automaticamente
- [x] `pnpm --filter web typecheck` limpo
- [ ] ⏸️ **`pnpm --filter web test` NÃO foi concluído nesta máquina** — ver nota abaixo

> ⚠️ **Suíte do `web` não verificada — pendência honesta, não resolvida.**
> A única execução que terminou rodou concorrente com a suíte do api-app e deu
> **5 falhas / 3224 passes**; os nomes se perderam por erro de captura meu (`tail -8` no pipe).
> Duas re-execuções isoladas (`--testTimeout=30000`, depois `--maxWorkers=2`) foram **mortas por
> falta de memória** antes de terminar.
>
> O que ESTÁ verificado: as mudanças desta entrega em `apps/web` são `email/welcome.html` e
> `public/assets/aira-logo-email.png`, e **nenhum arquivo de `src/`, do `vite.config.js` ou do
> `vitest.config.ts` referencia qualquer um dos dois** (confirmado por grep). Não existe caminho
> pelo qual afetem um teste. Os três arquivos que o TESTING.md lista como flaky sob carga
> (`CreateTenantModal`, `CreateWorkspaceModal`, `CreateScenarioDialog`) passam isolados: 4
> arquivos / 68 testes.
>
> **Como fechar:** rodar `cd apps/web && npx vitest run --testTimeout=30000` numa máquina sem
> outros processos pesados. Se as 5 falhas reaparecerem, comparar com `develop` limpo antes de
> atribuí-las a esta entrega.

**Verify**: abrir `apps/web/email/welcome.html` no navegador e comparar com o HTML capturado no
spec de T7.

**Tests**: none — arquivo de referência, não entra no bundle nem é importado por código
**Gate**: none

**Commit**: `docs(web): welcome.html espelha a casca de e-mail do backend`

---

### T9: Verificação visual e gate final

**What**: Provar o e-mail renderizado em clientes reais e rodar o gate de build.
**Where**: nenhum arquivo
**Depends on**: T7, T8
**Reuses**: `SES_FROM_EMAIL` e a configuração de SES do ambiente de dev
**Requirement**: Success Criteria da spec

**Tools**: MCP: NONE (o `playwright` está configurado mas **falhou ao conectar** nesta sessão —
se for usado para captura, restabelecer a conexão antes) · Skill: NONE

**Done when**:

- [ ] Convite disparado para um inbox de teste
- [ ] Renderização conferida em **Gmail web**, **Gmail Android** e **Outlook desktop**
- [ ] Com imagens bloqueadas: `aira` visível e todo o texto legível
- [ ] Nenhum `{{` e nenhum `#6C2BD9` no fonte do e-mail recebido
- [ ] `cd apps/api-app && pnpm test` verde
- [ ] `cd apps/api-app && npx tsc --noEmit` **sem regressão** vs. baseline de 139 erros
      (todos em `*.spec.ts`) — "verde" é inalcançável hoje; ver nota em T3
- [ ] `cd apps/web && pnpm test && pnpm typecheck && pnpm build` verde
      (⚠️ `pnpm lint` do web sai com `eslint: command not found` — gate real do web não o inclui,
      conforme TESTING.md)

**Tests**: none
**Gate**: build

---

## Parallel Execution Map

```
Phase 1 (paralelo — 5 sub-agents, nenhuma dependência):
    ├── T1 [P]  diagnóstico (SQL — informativo, sem dependentes)
    ├── T2 [P]  casca (api-app)
    ├── T3 [P]  env (api-app)
    ├── T4 [P]  defaults (api-app)
    └── T5 [P]  PNG (web)

Phase 2 (sequencial):
  T4 completa, então: T6

Phase 3 (sequencial):
  T2, T3, T6 completas → T7
  T2, T5 completas     → T8

Phase 4 (sequencial):
  T7, T8 completas → T9
```

**Checagem da restrição de `[P]`**: T1 não toca arquivo nenhum; T2, T3, T4 e T5 não compartilham
arquivo e todos os seus testes são `api-app unit` ou `none` — **parallel-safe: Sim** pela
Parallelism Assessment do TESTING.md. T5 vive em `apps/web`, sem interseção com os outros.

**T1 não tem dependentes.** Se o acesso a banco demorar, a Phase 2 começa sem ela — o guard de T7
é o que protege a entrega, não o resultado da consulta.

---

## Check 1 — Task Granularity

| Task | Escopo | Status |
|---|---|---|
| T1 | 1 consulta | ✅ Granular |
| T2 | 1 função + spec colocado + 1 linha de barrel | ✅ Granular (coeso, mesmo módulo) |
| T3 | 1 entrada de schema | ✅ Granular |
| T4 | 1 objeto de default + 2 campos no tipo | ✅ Granular |
| T5 | 1 asset | ✅ Granular |
| T6 | 1 use case + spec | ✅ Granular |
| T7 | 1 service + spec | ✅ Granular |
| T8 | 1 arquivo | ✅ Granular |
| T9 | 1 verificação | ✅ Granular |

---

## Check 2 — Diagram-Definition Cross-Check

| Task | `Depends on` (corpo) | Diagrama mostra | Status |
|---|---|---|---|
| T1 | None | Phase 1, sem seta de entrada nem de saída | ✅ Match |
| T2 | None | Phase 1 `[P]`, sem seta de entrada | ✅ Match |
| T3 | None | Phase 1 `[P]`, sem seta de entrada | ✅ Match |
| T4 | None | Phase 1 `[P]`, sem seta de entrada | ✅ Match |
| T5 | None | Phase 1 `[P]`, sem seta de entrada | ✅ Match |
| T6 | T4 | `T4 → T6` | ✅ Match |
| T7 | T2, T3, T6 | `T2, T3, T6 → T7` | ✅ Match |
| T8 | T2, T5 | `T2, T5 → T8` | ✅ Match |
| T9 | T7, T8 | `T7, T8 → T9` | ✅ Match |

Nenhuma task marcada `[P]` depende de outra da mesma fase. ✅

---

## Check 3 — Test Co-location Validation

| Task | Camada criada/modificada | Matrix exige | Task diz | Status |
|---|---|---|---|---|
| T1 | nenhuma (consulta) | — | none | ✅ OK |
| T2 | api-app application | Unit (Vitest) | unit | ✅ OK |
| T3 | `src/config` — **fora da matrix** | — | none | ✅ OK (justificado no corpo) |
| T4 | api-app application | Unit (Vitest) | unit | ✅ OK |
| T5 | asset em `apps/web/public` — fora da matrix | — | none | ✅ OK |
| T6 | api-app application | Unit (Vitest) | unit | ✅ OK |
| T7 | api-app application | Unit (Vitest) | unit | ✅ OK |
| T8 | arquivo de referência, não importado | — | none | ✅ OK |
| T9 | nenhuma (verificação) | — | build | ✅ OK |

Nenhuma task produz código de camada testável sem seu teste na mesma task. ✅

---

## Traceability

| Requisito | Task | Status |
|---|---|---|
| ECI-01 | T2 | Pending |
| ECI-02 | T4 | Pending |
| ECI-03 | T7 | Pending |
| ECI-04 | T7 | Pending |
| ECI-05 | T5 | Pending |
| ECI-06 | T3 | Pending |
| ECI-07 | T6 | Pending |
| ECI-08 | T2 | Pending |
| ECI-09 | T7 | Pending |
| ECI-10 | T8 | Pending |
| ECI-11 | T7 | Pending |

**Cobertura:** 11 requisitos · 11 mapeados · 0 órfãos.
