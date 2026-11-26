# Tasks — dev-scripts-secrets-from-env

**Status:** T1–T6 ✅ executadas 2026-07-20 · T7 pendente do usuário · **nada commitado**

## Resultado

| Task | Status | Nota |
|---|---|---|
| T1 | ✅ | 4 chaves no `.env` da raiz (gitignored) |
| T2 | ✅ | coletor duplicado nos 2 scripts — não compartilham módulo hoje, criar `lib/` seria desproporcional |
| T3 | ✅ | raiz somada às fontes do `e()`; 5 literais removidos |
| T4 | ✅ | `requireSecrets(rootEnv)` no `buildApiEnv` |
| T5 | ✅ | `.env.example` com as 6 chaves, sem valor |
| T6 | ✅ | ver Verificação abaixo |
| T7 | ⏳ | rotação das 5 credenciais — ação do usuário |

## Verificação executada

- `grep` dos 5 segredos em `scripts/` → **vazio**
- `git grep` em todo o tracked → achou **uma ocorrência extra não prevista**:
  `.specs/features/secret-manager-all-apis/spec.md:49` citava o `SES_SMTP_USER` real.
  Substituído por `<credencial IAM>`.
- Scripts **não aparecem** em nenhum `.yml`/`.yaml` de CI (risco descartado)
- Fail-loud do `bootstrap-local`: lista as 2 chaves faltantes numa mensagem
- Fail-loud do `provision-aws`: **primeira tentativa não exercitou o caminho** — remover
  as chaves só do `.env` da raiz não basta, porque os `.env` dos 4 apps as fornecem
  (precedência `app > raiz`, DSEC-02). Refeito removendo de TODAS as fontes: aborta
  listando as duas, antes de escrever qualquer coisa. Os 5 `.env` foram restaurados de
  backup e conferidos com `diff -q`.
- `provision-aws` ponta a ponta: secret `local/aira/app` íntegro (`DATABASE_URL`,
  `AZURE_OPENAI_API_KEY`, `OPENAI_API_KEY`, `SES_SMTP_USER`, `AZURE_OPENAI_IMAGE_KEY`
  todos preenchidos)
- `api-ai-squad` resolve `localhost:5432/aira_app` — sem regressão da spec anterior

## Abordagem técnica

Uma peça nova, compartilhada pelos dois scripts: um coletor de obrigatórias que acumula
o que faltou e aborta uma vez só (DSEC-03), em vez de cada chamada falhar por conta
própria. Algo como:

```js
const missing = [];
const required = (key, lookup) => {
  const value = lookup(key);
  if (!value) missing.push(key);
  return value ?? '';
};
// …monta tudo…
if (missing.length) abortWithMissingKeys(missing);   // antes de escrever qualquer coisa
```

O ponto de abortar importa: **depois** de montar o objeto inteiro (para juntar todas as
faltas) e **antes** de escrever `.env` ou chamar o LocalStack.

No `provision-aws.mjs` o `e()` ganha a raiz como fonte adicional:
`{...parseEnvFile(join(ROOT, '.env')), ...appVars}` — app vence raiz (DSEC-02).

No `bootstrap-local.mjs` o `buildApiEnv` já recebe `rootEnv`; as chaves passam a sair
dele em vez do literal.

---

## T1 — `.env` da raiz recebe as 4 chaves faltantes

**O quê:** acrescentar `DATABASE_URL`, `AZURE_OPENAI_API_KEY`, `OPENAI_API_KEY` e
`AZURE_OPENAI_IMAGE_KEY` ao `.env` local, com os valores hoje hardcoded. Vem primeiro
para que o fail-loud das tasks seguintes não trave a própria verificação.
**Onde:** `.env` (gitignored, não versionado)
**Requisitos:** DSEC-04
**Pronto quando:** as 6 chaves de segredo resolvem a partir da raiz
**Gate:** `grep -c` das 6 chaves no `.env` = 6

## T2 — Coletor de obrigatórias + fail-loud

**O quê:** helper que acumula chaves faltantes e aborta com a lista completa, apontando o
`.env` da raiz como lugar de preencher. Escrito uma vez e usado pelos dois scripts (nota:
os scripts não compartilham módulo hoje — se criar um `scripts/dev/lib/` for
desproporcional, duplicar a função pequena é aceitável; registrar a escolha aqui).
**Onde:** `scripts/dev/provision-aws.mjs`, `scripts/dev/bootstrap-local.mjs`
**Depende de:** —
**Requisitos:** DSEC-03
**Pronto quando:** faltando 2 chaves, a mensagem lista as 2 e nada é escrito
**Gate:** execução manual com `.env` mutilado (usar cópia, **não** o `.env` real)

## T3 — `provision-aws.mjs`: raiz como fonte + remoção dos literais

**O quê:** somar o `.env` da raiz às fontes do `e()` (precedência `app > raiz`) e trocar
os 5 fallbacks literais por obrigatórias. Preservar o tratamento de string vazia
documentado em `provision-aws.mjs:309`.
**Onde:** `scripts/dev/provision-aws.mjs:~300-430`
**Depende de:** T1, T2
**Requisitos:** DSEC-01, DSEC-02
**Pronto quando:** nenhum literal de segredo no arquivo; provisionamento roda igual
**Gate:** `pnpm provision:aws` (ou equivalente) verde + grep de segredo vazio

## T4 — `bootstrap-local.mjs`: `rootEnv` em vez de literais

**O quê:** `DATABASE_URL` e `AZURE_OPENAI_API_KEY` do `buildApiEnv` passam a sair do
`rootEnv`, como obrigatórias.
**Onde:** `scripts/dev/bootstrap-local.mjs:160-181`
**Depende de:** T1, T2
**Requisitos:** DSEC-01
**Pronto quando:** os `.env` gerados saem idênticos aos de hoje
**Gate:** `pnpm bootstrap:local` + diff dos `.env` gerados contra o estado anterior

## T5 — `.env.example` da raiz

**O quê:** as chaves novas, **sem valor**, com comentário de onde obter cada uma.
**Onde:** `.env.example`
**Depende de:** T3, T4
**Requisitos:** DSEC-05
**Pronto quando:** um dev novo consegue preencher o `.env` lendo só o exemplo
**Gate:** revisão manual; `git diff .env.example` sem segredo

## T6 — Verificação final

**O quê:** grep adversarial dos 5 segredos em `scripts/`; confirmar que os scripts não
são usados no `.gitlab-ci`; rodar os dois scripts ponta a ponta; mostrar o `git diff`
completo ao usuário (o `provision-aws.mjs` tem 344 linhas removidas não commitadas
convivendo com esta mudança).
**Depende de:** T1–T5
**Requisitos:** DSEC-01, riscos
**Gate:** manual — o resultado, inclusive falha, é reportado e não presumido

## T7 — Rotação das 5 credenciais (usuário)

Ver DSEC-06. Não é código. A spec não fecha com as chaves ainda válidas.

---

## Ordem

```
T1 ─ T2 ─┬─ T3 ─┐
         └─ T4 ─┴─ T5 ─ T6
T7 (usuário, independente)
```

T3 e T4 tocam arquivos diferentes e poderiam ser paralelas; em série custa pouco e evita
o risco de working dir concorrente já registrado como lição do projeto.
