# Site key do reCAPTCHA v3 no build do apps/web

**Data:** 2026-08-07
**Escopo:** Medium — 1 linha em 1 arquivo (`apps/web/buildspec.yml`)
**Origem:** pedido para levar 6 variáveis do Secret Manager ao buildspec do apps/web

---

## 🔴 O reCAPTCHA do front está quebrado em dev/homolog agora

O `apps/web/buildspec.yml` monta o `.env.production` na fase `build` com **duas** variáveis
(linhas 128-129):

```yaml
- echo "VITE_API_URL=https://aira-plataform-gateway.mjvmobile.com.br/api" >> .env.production
- echo "VITE_GOOGLE_CLIENT_ID=485694262172-...apps.googleusercontent.com" >> .env.production
```

`VITE_RECAPTCHA_SITE_KEY` não está lá. A cadeia de consequência:

| Onde                       | O que acontece                                                       |
| -------------------------- | -------------------------------------------------------------------- |
| `apps/web/src/lib/env.ts:19` | `import.meta.env.VITE_RECAPTCHA_SITE_KEY ?? ''` → **string vazia**   |
| `apps/web/src/main.tsx:20`   | `<GoogleReCaptchaProvider reCaptchaKey={''}>`                        |
| Navegador                  | o script do reCAPTCHA sobe sem chave; nenhum token é emitido           |
| `api-auth` `captcha.guard` | recebe requisição sem token e reprova, se `RECAPTCHA_ENABLED=true`     |

O reCAPTCHA v3 entrou no login em `feat/captcha` (`66192919`, promovido a homolog em
`adc2ec08`), mas o build do front nunca passou a chave. **Esta é a variável que de fato falta.**

---

## Escopo: 1 das 6 variáveis pedidas

As 6 chaves **existem** em `dev/aira/app` — confirmado em 2026-08-07 com
`AWS_PROFILE=aws_aira_plataform`. Mas só uma tem efeito no build do front:

| Variável                         | Quem consome                          | Entra no build do web?                       |
| -------------------------------- | ------------------------------------- | -------------------------------------------- |
| **`VITE_RECAPTCHA_SITE_KEY`**    | `apps/web/src/lib/env.ts:18`          | ✅ **SIM — é a entrega desta spec**           |
| `VITE_RECAPTCHA_ENABLED`         | **ninguém** — 0 ocorrências no repo   | ❌ inerte                                     |
| `VITE_RECAPTCHA_SCORE_THRESHOLD` | **ninguém** — 0 ocorrências no repo   | ❌ inerte                                     |
| `RECAPTCHA_ENABLED`              | `api-auth/src/config/env.ts:36`       | ❌ runtime do api-auth, via ECS               |
| `RECAPTCHA_SECRET_KEY`           | `api-auth/src/config/env.ts:37`       | ❌ runtime do api-auth, via ECS — **segredo** |
| `RECAPTCHA_SCORE_THRESHOLD`      | `api-auth/src/config/env.ts:38`       | ❌ runtime do api-auth, via ECS               |

Medição das duas linhas "inerte":

```
$ grep -rn "VITE_RECAPTCHA_ENABLED\|VITE_RECAPTCHA_SCORE_THRESHOLD" .   # sem node_modules
(nenhum resultado)
```

**Por que as 3 sem prefixo não resolvem nada aqui:** o Vite só expõe ao bundle o que começa
com `VITE_` (`envPrefix` padrão). Uma linha `RECAPTCHA_SECRET_KEY=...` no `.env.production`
não chega ao `dist/` — e o container do front é um `httpd` servindo estático, sem processo
Node que pudesse lê-las. Elas precisam chegar à **task definition do ECS do api-auth**, não a
este buildspec. Fora do escopo por decisão (ver Pendências).

⚠️ **E o `RECAPTCHA_SECRET_KEY` não pode entrar aqui de jeito nenhum:** o `.env.production` é
criado dentro do checkout do CI e o bloco `artifacts` publica `**/*` excluindo só
`node_modules`/`dist`/`coverage`/`.turbo` — o arquivo iria em texto claro para o bucket de
artefatos, além de ficar commitado no git.

---

## Por que literal, e não `env.secrets-manager`

A escolha natural seria estender o bloco `secrets-manager` que o arquivo já usa (linhas 40-42).
**A permissão não existe.** Medido em 2026-08-07:

```
$ aws iam get-role-policy --role-name codebuild-FRONTEND-service-role \
    --policy-name Acesso_Secret_Managar_Sonar --query PolicyDocument
{
  "Effect": "Allow",
  "Action": ["secretsmanager:GetSecretValue"],
  "Resource": "arn:aws:secretsmanager:us-east-1:546494700342:secret:sonar/auth-jbeaH7*"
}
```

- A `CodeBuildBasePolicy-FRONTEND-us-east-1` **não menciona** `secretsmanager`.
- Não há outra policy de secret na role (`Access_S3_Frontend`, `devops-s3`, `ECR`, `CodeBuildVpcPolicy`).
- `dev/aira/app` é `...:secret:dev/aira/app-CyRVet` — **fora** do `Resource` acima.

O CodeBuild resolve `env.secrets-manager` **antes da primeira fase**. Um `AccessDeniedException`
ali derruba o build inteiro, não uma etapa — exatamente a classe de falha que manteve o deploy
do front parado de 28/07 a 03/08 (ver `.specs/features/buildspec-versionado-web/spec.md`).
**Usar o Secret Manager hoje troca um reCAPTCHA quebrado por um deploy quebrado.**

**A site key não é segredo.** O reCAPTCHA v3 exige que o navegador a receba: ela vai no HTML/JS
entregue a qualquer visitante, por design do Google. O `.env.example` da raiz já registra isso
(linhas 85-86: *"`VITE_RECAPTCHA_SITE_KEY` → chave pública"*). Escrevê-la literal é o mesmo
tratamento que a linha 129 já dá ao `VITE_GOOGLE_CLIENT_ID`, que também é público.

---

## Requisitos

**R1 — A site key chega ao bundle de produção.**
`apps/web/buildspec.yml`, fase `build`, imediatamente após a linha do `VITE_GOOGLE_CLIENT_ID`:

```yaml
- echo "VITE_RECAPTCHA_SITE_KEY=6LfsW2otAAAAAMw_JrWbZV2aQu1fvrfnImXONYCF" >> .env.production
```

**R1.1** — o valor é idêntico, byte a byte, ao de `dev/aira/app:VITE_RECAPTCHA_SITE_KEY`.
**R1.2** — a linha fica **depois** do `cd apps/web` (linha 123), como as duas irmãs. O
`.env.production` precisa nascer em `apps/web/`, que é o root do Vite.
**R1.3** — comentário curto no arquivo dizendo que é chave **pública** e que a `secret key`
correspondente é do api-auth, para ninguém "consertar" isso mudando a variável errada.

**R2 — Nada mais muda.**
Nenhuma das outras 5 variáveis entra neste buildspec. Sem alteração em `src/`, sem
`env.secrets-manager`, sem tocar no bloco `artifacts`.

**R3 — A guarda do buildspec continua passando.**
`node scripts/dev/sonar-buildspec-check.mjs --target=web` (linha 88) roda em todo build; a
mudança não pode reprová-la.

---

## Verificação

| # | Como provar                                                                                                 | Resultado esperado                        |
| - | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| V1 | `VITE_RECAPTCHA_SITE_KEY=6Lfs... pnpm --filter web run build` e depois `grep -rl "6LfsW2otAAAAAMw" apps/web/dist` | ao menos 1 arquivo em `dist/assets/` casa |
| V2 | O mesmo build **sem** a variável → mesmo `grep`                                                              | nenhum arquivo casa (prova que V1 mede o efeito da variável, não um resquício) |
| V3 | `node scripts/dev/sonar-buildspec-check.mjs --target=web`                                                    | exit 0                                    |
| V4 | `python3 -c "import yaml,sys; yaml.safe_load(open('apps/web/buildspec.yml'))"` ou equivalente                 | parseia sem erro                          |
| V5 | Após merge em `homolog`: log do build `FRONTEND` mostra o `echo` executado e a fase `BUILD` verde             | `Running command echo "VITE_RECAPTCHA_SITE_KEY=..."` |
| V6 | UAT: login em dev com `RECAPTCHA_ENABLED=true` no api-auth                                                   | login conclui; sem erro do reCAPTCHA no console |

V2 é o que impede o falso verde: um `dist/` velho contendo a chave passaria V1 sozinho.

### Resultado — executado em 2026-08-07

| # | Resultado | Evidência |
| - | --------- | --------- |
| V1 | ✅ | `apps/web/dist/assets/index-BYba6SB9.js` — **1** arquivo casa |
| V2 | ✅ | mesma árvore, `env -u VITE_RECAPTCHA_SITE_KEY` → **0** arquivos casam, 28 assets gerados |
| V3 | ✅ | `sonar-buildspec-check --target=web` → **11/11 OK**, exit 0 |
| V4 | ✅ | parse com `yaml@2.8.3`: 10 comandos na fase `build`, todos string; o novo é o índice **4**, depois do `cd apps/web` (índice 1) → R1.2 satisfeito |
| V5 | ⏳ | depende de merge em `homolog` |
| V6 | ⏳ | UAT, depende de V5 |

V1 e V2 rodaram na **mesma** árvore, com `rm -rf apps/web/dist` antes de cada um; a única
diferença entre eles é a linha do `.env.production`. Isso é o que torna V1 uma medição do
efeito da variável, e não a constatação de que a chave existe em algum lugar.

### 🔴 Achado colateral: o lockfile estava fora de sincronia

`pnpm --filter web run build` **não rodava** nesta árvore:

```
src/main.tsx(4,41): error TS2307: Cannot find module 'react-google-recaptcha-v3'
src/features/auth/components/LoginForm.tsx(11,36): error TS2307: ...
```

`react-google-recaptcha-v3@^1.11.0` está em `apps/web/package.json:52` desde `feat/captcha`,
mas **nunca entrou no `pnpm-lock.yaml`**. O CI do front escapa porque roda
`pnpm install --frozen-lockfile=false` (linha 94) — ao custo de resolver `^1.11.0` a cada
build, sem determinismo. Corrigido em **commit separado**, +22 linhas puramente aditivas.
⚠️ Verificar se isso quebrava os Dockerfiles de `api-app`/`api-gateway`, que instalam com
lock congelado — é a mesma classe de drift já registrada para o `api-app`.

⚠️ **V5 e V6 dependem de merge em `homolog`** — o pipeline `FRONTEND` dispara de `homolog`,
não de `develop`. Merge em `develop` não gera build nem análise.

---

## Pendências geradas (fora desta spec)

1. **api-auth não recebe as 3 variáveis por este caminho.** Confirmar se a task definition do
   ECS do api-auth em dev/homolog injeta `RECAPTCHA_ENABLED`, `RECAPTCHA_SECRET_KEY` e
   `RECAPTCHA_SCORE_THRESHOLD` a partir de `dev/aira/app`. Se não injetar, o guard reprova todo
   login assim que a flag ligar — e nenhuma mudança de buildspec conserta isso.
2. **Pedido à infra: liberar `dev/aira/app` para a `codebuild-FRONTEND-service-role`.**
   Adicionar `arn:aws:secretsmanager:us-east-1:546494700342:secret:dev/aira/app-CyRVet*` à
   policy inline. Destrava mover as 3 `VITE_*` (incluindo `VITE_API_URL` e
   `VITE_GOOGLE_CLIENT_ID`) do literal para `env.secrets-manager`, encerrando a dívida que o
   próprio buildspec declara nas linhas 125-127.
3. **`VITE_RECAPTCHA_ENABLED` / `VITE_RECAPTCHA_SCORE_THRESHOLD` estão no secret sem consumidor.**
   Ou o front passa a lê-las (mudança de produto: flag para não montar o provider), ou saem do
   secret. Hoje são ruído que sugere um comportamento que não existe.
