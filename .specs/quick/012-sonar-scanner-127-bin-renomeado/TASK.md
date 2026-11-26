# 012 — `sonar-scanner: exit 127` no CodeBuild API-SQUAD

**Status:** implementado em `fix/sonar-scanner-pin-versao`; falta MR → develop → homolog e o build verde
**Escopo:** 2 arquivos
**Data:** 2026-07-31

---

## Sintoma

```
[Container] 2026/07/31 23:17:25 Running command sonar-scanner -Dsonar.projectKey=...
/codebuild/output/tmp/script.sh: 4: sonar-scanner: not found
Phase complete: PRE_BUILD State: FAILED  —  exit status 127
```

Build `fdb802f8` (31/07 20:14 BRT), commit `4cbaba81` em `homolog`. O deploy do serviço
está parado de novo — desta vez **depois** de o gate ter sido resolvido.

## Causa raiz

**Não é PATH.** O commit anterior (`a6797f65`, "poe o sonar-scanner no PATH depois da
troca de runtime do Node") atacou a hipótese errada, e o próprio log prova:

```
Running command export PATH="$(npm config get prefix)/bin:$PATH"
Running command command -v sonar-scanner || echo "[buildspec] AVISO..."
[buildspec] AVISO - sonar-scanner segue fora do PATH ... PATH=/usr/local/bin:...
```

`npm config get prefix` = `/usr/local`, e `/usr/local/bin` **já era o primeiro item do
PATH**. O `export` é no-op. O binário não está fora do PATH: **ele não existe com esse
nome**.

### O mecanismo

`npm install -g sonarqube-scanner` **sem versão fixada**. O `latest` do pacote mudou de
major, e o major novo renomeou o binário:

| versão | publicada  | `bin` | `engines.node` |
|---|---|---|---|
| 4.3.8 | 2025-09-24 | `sonar`, `sonar-scanner` | `>=18` |
| **4.4.0** | 2026-07-16 | `sonar`, `sonar-scanner`, `sonar-scanner-npm` | `>=18` |
| **5.0.0** | 2026-07-20 | **só `sonar-scanner-npm`** | **`>=22.12.0`** |

A resolução do npm é sensível a `engines`, então o Node do build decide a versão:

| build | Node / npm | versão instalada | `sonar-scanner` | resultado |
|---|---|---|---|---|
| `887da06a` 17:58 | v18.20.8 / 10.8.2 (default da imagem) | **4.4.0** | existe | ✅ SUCCEEDED |
| `fdb802f8` 20:14 | v24.14.0 / 11.7.0 (`runtime-versions`) | **5.0.0** | **não existe** | ❌ 127 |

Prova direta no log verde: `[INFO] Bootstrapper: Version: 4.4.0` — e o EBADENGINE
(`commander@14 required node>=20, current v18.20.8`) mostrando que o Node 18 segurava a
resolução em 4.4.0.

**Foi o `runtime-versions: nodejs: '24'` que introduzimos no buildspec versionado
(`672c40b0`) que puxou o gatilho.** O `latest` flutuante já era a mina; subir o Node de 18
para 24 a pisou. A troca de Node é necessária (`import.meta.dirname` é `undefined` no 18 e
o passo de cobertura depende dele) — o que não pode ficar é a dependência sem pin.

## Correção proposta

### 1. `apps/api-ai-squad/buildspec.yml`

- `npm install -g sonarqube-scanner` → `npm install -g sonarqube-scanner@4.4.0`
  4.4.0 é **exatamente** a versão que produziu a última análise verde neste pipeline
  (3 h atrás), mantém o binário `sonar-scanner` e roda mais limpa no Node 24 do que
  rodava no 18 (o EBADENGINE do `commander@14` desaparece).
- Remover o `export PATH=...` (no-op, provado acima).
- Reescrever o bloco de comentário que afirma a hipótese de PATH — hoje ele documenta uma
  causa errada e mandaria o próximo leitor para o mesmo beco.
- Manter o `command -v sonar-scanner`, com a mensagem apontando para a causa real
  (binário renomeado / versão não fixada), não para PATH.

### 2. `scripts/dev/sonar-buildspec-check.mjs`

Somar uma 9ª checagem: **o install do scanner tem de estar pinado**. A guarda hoje tem
8/8 OK e passou verde num build que morreu logo em seguida — ela cobre o quality gate e
não cobre a dependência flutuante que derrubou este.

## Por que NÃO migrar para 5.0.0 agora

É defensável (Node 24 satisfaz `>=22.12.0`) e o `startsWith('sonar-scanner')` da guarda
até aceitaria `sonar-scanner-npm`. Mas seria trocar duas variáveis com o pipeline
vermelho, num major cuja compatibilidade de CLI não foi testada aqui. Fica como follow-up
com o deploy verde.

## Verificação — executada

Duas checagens novas (não uma): pin exato **e** coerência versão×binário. Placar foi de
8/8 para **10/10**.

```
node scripts/dev/sonar-buildspec-check.mjs             → 10/10 OK, exit 0
node scripts/dev/sonar-buildspec-check.mjs --self-test → 11/11 OK, exit 0
```

**Prova por mutação contra o buildspec real** — verde sozinho não provaria nada, já que a
guarda deu 8/8 num build que morreu 60 s depois:

| mutação | resultado |
|---|---|
| remover o pin (= estado exato do build `fdb802f8`) | `FALHA install do scanner com versao fixa` + `FALHA binario ... versao indeterminada`, exit 1 |
| pinar `@5.0.0` mantendo a chamada `sonar-scanner` | `FALHA binario invocado existe na versao fixada — sonar-scanner × 5.0.0 (publica: sonar-scanner-npm)`, exit 1 |

Ou seja: **a guarda teria pego este bug antes do build.**

YAML validado com parser de verdade (`yaml.safe_load`), não por leitura: `version` continua
string `0.2`, nenhum comando virou mapa (a armadilha do `AVISO: `), `pre_build` foi de 10
para 9 comandos (saiu o `export PATH`), `artifacts` intacto.

**Falta:** verde de verdade = build do pipeline com `Bootstrapper: Version: 4.4.0` no log e
`PRE_BUILD SUCCEEDED`.

## Nota operacional

O buildspec **já é arquivo do repo** (`source.buildspec = apps/api-ai-squad/buildspec.yml`,
aplicado pela infra em 31/07 ~18:39). Este é o primeiro conserto de CI deste serviço que
não depende de pedido à infra: **é commit**. Precisa chegar a `homolog` para o pipeline
pegar.
