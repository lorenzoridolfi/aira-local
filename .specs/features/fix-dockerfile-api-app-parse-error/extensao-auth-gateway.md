# Extensão da guarda de Dockerfile ao api-auth e ao api-gateway

**Status:** implementado e validado localmente · MRs **!349** (`homolog`) e **!350** (`develop`) abertas
**Branches:** `chore/dockerfile-check-auth-gateway` · `chore/dockerfile-check-auth-gateway-develop`
**Commit:** `a400844d` (cherry-pick `f49e0bf6`)
**Data:** 2026-08-15
**Origem:** replica a guarda de [`spec.md`](./spec.md) / MR !347

---

## 1. Levantamento

O pedido foi "os mesmos ajustes". Os ajustes do `api-app` eram **dois**, e só **um** se aplica aqui.

### O que NÃO se aplica: a correção do `\`

| Serviço | `--check` no Dockerfile (15/08) | Últimos 4 builds |
|---|---|---|
| `api-auth` | **exit 0** | 4× SUCCEEDED |
| `api-gateway` | **exit 0** | 4× SUCCEEDED |

O parse error era **exclusivo do `api-app`**. A varredura dos 7 Dockerfiles do repositório atrás
de `/usr/local/include/node` já havia mostrado isso na investigação original: só `api-app`
casava. Não há defeito a corrigir nestes dois serviços.

### O que se aplica: a guarda

Ambos são elegíveis, e por motivos verificados — não presumidos:

- buildspec **versionado no repositório** e apontado pelo projeto CodeBuild
  (`source.buildspec = apps/<serviço>/buildspec.yml`);
- ambiente `aws/codebuild/amazonlinux-x86_64-standard:6.0` com **`privilegedMode: true`**;
- `DOCKER_BUILDX_VERSION=0.32.1` observado no `printenv` de um build real (`--check` exige >= 0.15);
- os dois têm `docker build -f apps/<serviço>/Dockerfile … .` na fase `build`, isto é, o mesmo
  ponto de falha tardio que a guarda antecipa.

---

## 2. A armadilha: o comentário não pode ser copiado

No `api-app`, a guarda é o **único** passo fail-loud do arquivo, e o comentário gasta um
parágrafo justificando a exceção à convenção `|| echo AVISO`.

**Nestes dois não é exceção.** Levantado comando a comando:

| Passo | api-auth | api-gateway |
|---|---|---|
| `pnpm install` | fail-loud | fail-loud |
| `test:coverage` | fail-soft (`\|\| echo`) | **fail-loud** |
| `sonar-scanner` | fail-loud | fail-loud |

Copiar o texto do `api-app` teria versionado uma afirmação falsa. O comentário foi reescrito em
cada arquivo, e diz explicitamente que **não havia defeito aqui** — para que ninguém, meses
depois, leia o commit e conclua que estes pipelines quebraram.

---

## 3. Requisitos

| ID | Requisito |
|---|---|
| **R1** | Um Dockerfile inválido em `api-auth`/`api-gateway` deve ser detectado antes da suíte e do Sonar. |
| **R2** | A guarda deve aprovar os Dockerfiles atuais — a mudança não pode quebrar pipelines verdes. |
| **R3** | O comentário deve refletir a convenção **deste** arquivo, não a do `api-app`. |
| **R4** | A mudança deve alcançar `homolog` **e** `develop`. |

---

## 4. Validação

Local, Docker 29.4.1. Executada nas duas bases (`homolog` e `develop`).

| # | Verificação | api-auth | api-gateway |
|---|---|---|---|
| V1 | `--check` no Dockerfile real (R2) | exit 0 | exit 0 |
| V2 | `--check` em cópia quebrada de propósito (R1) | **exit 1** | **exit 1** |
| V3 | `docker build` completo | **exit 0** | **exit 0** |
| V4 | imagem: `node -v` | `v24.18.1` | `v24.18.1` |
| V5 | imagem: npm/pnpm/yarn | ausentes | ausentes |
| V6 | imagem: `CMD` | `node dist/main.js` | `node dist/server.js` |
| V7 | buildspec parseável | OK (9 cmds) | OK (14 cmds) |
| V8 | `sonar-buildspec-check --target` | **11/11** | **11/11** |

**V2 é a que sustenta a mudança.** Sem ela, a guarda estaria apenas "passando" em arquivos que
já eram válidos, o que não prova nada. Quebrar uma cópia de propósito e ver exit 1 prova que ela
discrimina *nestes* arquivos.

Evidência adicional, de produção: a guarda **já rodou** no `API-APP` depois da !347 —
`Check complete, no warnings found`, 25s antes da suíte, num pipeline que terminou verde de
ponta a ponta.

**Pendente:** execução verde dos pipelines `API-AUTH` e `API-GATEWAY` após o merge.

---

## 5. Entrega (R4)

Duas MRs, **duas branches**, porque `homolog` e `develop` divergiram (9 commits × 2):

- **!349** → `homolog`, branch `chore/dockerfile-check-auth-gateway`;
- **!350** → `develop`, branch `chore/dockerfile-check-auth-gateway-develop` (cherry-pick).

---

## 6. Achado fora de escopo

O `sonar-buildspec-check`, rodado sem `--target`, reprova o alvo **`web`**:

```
[web] apps/web/buildspec.yml
  FALHA nenhum comando `sonar-scanner` no buildspec
```

Pré-existente — o buildspec do `web` não foi tocado aqui. Não investigado.

## 7. Risco residual

A guarda cobre agora `api-app`, `api-auth` e `api-gateway`. Seguem **sem** validação
equivalente: `web`, `api-personas-sinteticas-quali`, `api-ai-squad` e `api-ai-squad-legacy`.
