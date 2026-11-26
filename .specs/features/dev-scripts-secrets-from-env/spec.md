# Scripts de dev sem segredo hardcoded — credenciais vêm do `.env`

**Status:** EXECUTADA 2026-07-20 (DSEC-01..05 ✅ · DSEC-06 pendente do usuário) — **não commitada**
**Criada:** 2026-07-20
**Escopo:** Medium (2 scripts + `.env`/`.env.example`), mas sensível a segurança
**Arquivos:** `scripts/dev/bootstrap-local.mjs`, `scripts/dev/provision-aws.mjs`

## Problema

Os dois scripts de provisionamento local carregam **credenciais de produção reais** como
valores literais, e ambos estão versionados. O mecanismo é sempre o mesmo: o helper
`e(key, fallback)` do `provision-aws.mjs` (e o objeto literal do `buildApiEnv` no
`bootstrap-local.mjs`) usa um segredo real como *fallback* para quando o `.env` não traz
a chave.

Inventário completo (todos commitados e presentes no `HEAD`):

| Segredo | Onde |
|---|---|
| Senha do RDS dev (`airaadmin`) | `bootstrap-local.mjs:180`, `provision-aws.mjs:360` |
| Chave OpenAI (`sk-proj-…`) | `provision-aws.mjs:382` |
| Chave Azure OpenAI | `bootstrap-local.mjs:177`, `provision-aws.mjs:321` |
| SES SMTP user + pass (credencial IAM) | `provision-aws.mjs:356-357` |
| Azure OpenAI image key | `provision-aws.mjs:426` |

Um `git clone` do repositório entrega as cinco. O `.env` da raiz, por outro lado, **é
gitignored** (`.gitignore:25`) — é o destino certo para esses valores.

## Objetivo

Nenhum segredo literal nos dois scripts. Ambos passam a ler as credenciais do `.env` da
raiz e **falham de forma explícita** quando alguma falta, em vez de cair num valor
embutido.

## Decisões do usuário (2026-07-20)

| Gray area | Decisão |
|---|---|
| Escopo | **Os 5 segredos**, não só o do banco — mesmo mecanismo, mesmo conserto |
| Falta a chave no `.env` | **Fail-loud**, listando de uma vez tudo que está faltando |
| Rotação | Documentada na spec como ação do usuário |

## Descoberta que molda o design

`provision-aws.mjs` **não lê o `.env` da raiz**. O helper `e()` resolve contra `appVars`,
que é o merge dos `.env` dos apps (`api-app`, `api-auth`, `api-gateway`,
`api-personas-sinteticas-quali`, `api-ai-squad`). O `bootstrap-local.mjs`, ao contrário,
já trata o `.env` da raiz como fonte de verdade (`syncFromTemplates`).

Logo, "buscar do `.env`" exige **acrescentar** a raiz às fontes do `provision-aws.mjs` —
não é só apagar o fallback. Precedência escolhida: `apps/*/.env > raiz`, ou seja o `.env`
do app continua vencendo onde já existe (preserva o comportamento atual) e a raiz preenche
exatamente o buraco que o literal preenchia.

Estado atual do `.env` da raiz: já tem `SES_SMTP_USER`/`SES_SMTP_PASS`; faltam
`DATABASE_URL`, `AZURE_OPENAI_API_KEY`, `OPENAI_API_KEY` e `AZURE_OPENAI_IMAGE_KEY`.

## Requisitos

### DSEC-01 — Zero segredo literal nos dois scripts
Nenhum dos cinco valores aparece em `scripts/dev/*.mjs`.

**Aceite:** `grep -nE "iVPv=|sk-proj-|GAdb0ra4|AKIAUFRJ|BJA8aGud|01cec8c2" scripts/dev/`
retorna vazio.

### DSEC-02 — `provision-aws.mjs` lê o `.env` da raiz
O `e()` passa a resolver também contra o `.env` da raiz, com precedência
`apps/*/.env > raiz`. Comportamento de chave-presente-porém-vazia (o `''` tratado como
ausente, já documentado em `provision-aws.mjs:309`) é preservado.

**Aceite:** com a chave só na raiz, o `e()` a encontra; com a chave nos dois, o valor do
app vence.

### DSEC-03 — Fail-loud agregado
Quando alguma credencial obrigatória não é resolvida por nenhuma fonte, o script aborta
**antes** de escrever qualquer `.env` ou tocar o LocalStack, com uma mensagem que lista
**todas** as chaves faltantes de uma vez (não uma por execução) e diz onde preenchê-las.

**Aceite:** rodar com o `.env` sem duas das chaves lista as duas numa única mensagem.

### DSEC-04 — Segredos presentes no `.env` da raiz
As quatro chaves ausentes são acrescentadas ao `.env` local com os valores atuais, para
que o fluxo de quem já usa a máquina continue funcionando sem reconfiguração.

**Aceite:** `pnpm bootstrap:local` e o provisionamento rodam sem intervenção manual.

### DSEC-05 — `.env.example` documenta o que preencher
As chaves novas entram no `.env.example` da raiz **sem valor**, com comentário dizendo de
onde tirar cada uma. Nenhum segredo real no arquivo versionado.

**Aceite:** `.env.example` tem as chaves; `git diff` do arquivo não contém segredo.

### DSEC-06 — Rotação (ação do usuário, não é código)
As cinco credenciais estão no histórico do git e **continuam válidas**. Removê-las do
`HEAD` não as remove do histórico. Ação requerida:

1. **RDS dev** — rotacionar a senha do `airaadmin`; atualizar `dev/aira/app` e
   `local/aira/app`.
2. **OpenAI** — revogar a chave `sk-proj-…` no dashboard (commit `2d980367`).
3. **Azure OpenAI** — rotacionar a key do recurso `aira.openai.azure.com` e a image key.
4. **AWS IAM (SES SMTP)** — rotacionar a access key `AKIAUFRJ…`.

Ordem sugerida: OpenAI e Azure primeiro (chave de LLM exposta é a de exploração mais
barata), depois IAM, depois o RDS (que exige coordenar os secrets).

**Aceite:** confirmação do usuário. Não bloqueia DSEC-01..05.

## Fora de escopo

- Reescrever o histórico do git (`filter-repo`) — decisão do usuário.
- Os outros `.env` de app que possam ter segredo (não auditados aqui).
- As 344 linhas removidas do `provision-aws.mjs` que estão no working tree sem commit —
  **atenção**, elas convivem com esta mudança; ver Riscos.

## Riscos

| Risco | Mitigação |
|---|---|
| O `provision-aws.mjs` tem 344 linhas removidas não commitadas; editá-lo agora mistura dois trabalhos | Trabalhar sobre o working tree como está e **mostrar o diff** ao usuário antes de qualquer commit |
| Fail-loud quebra o fluxo de quem tem `.env` parcial | DSEC-04 preenche o `.env` local antes; a mensagem diz exatamente o que falta |
| Alguém depende do fallback em CI | Verificado: os scripts são de dev local (`scripts/dev/`), não aparecem no `.gitlab-ci` — confirmar na execução |
