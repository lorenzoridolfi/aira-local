# Verificação — buildspec versionado do api-personas-sinteticas-quali

**Spec:** [`spec.md`](./spec.md) | **Tasks:** [`tasks.md`](./tasks.md)
**Data da verificação local:** 2026-08-03

---

## Verificação local (antes do merge)

### L1 — `test-coverage.mjs` gera `coverage.xml`

Comando: `node scripts/test-coverage.mjs` (dentro de
`apps/api-personas-sinteticas-quali`, venv criado do zero pelo `ensureVenv()`).

```
2 failed, 202 passed, 78 deselected, 22 warnings in 15.75s
TOTAL   4949   2231    55%
Coverage XML written to file coverage.xml
[test-coverage] ⚠️  a suíte falhou, mas a cobertura FOI gerada — seguindo.
```

**Linha de base registrada:** 204 testes selecionados (`not pg`), **55% de cobertura**.
As 2 falhas (`test_config.py::test_env_branch_resolves_and_defaults` e
`test_config.py::test_personas_concurrency_sanitization[None-3]`) são pré-existentes,
não relacionadas a esta mudança, e não impedem a análise: `test-coverage.mjs` sai `0`
porque o XML foi regravado — comportamento por design (R3.5).

**✅ L1 PASSOU.**

> ⚠️ **CORREÇÃO de 2026-08-03, depois do primeiro build — este número saiu do
> interpretador ERRADO.** O `.venv` local foi criado com **Python 3.14.3**, não 3.13:
>
> ```
> $ python3.13 --version
> pyenv: python3.13: command not found
> $ python3 --version
> Python 3.14.3
> $ grep version .venv/pyvenv.cfg
> version = 3.14.3
> ```
>
> `findSystemPython()` deste serviço tenta `python3.13` e, ao falhar, **cai em `python3`
> sem conferir a versão** — não tem o `REQUIRED_MINOR` que o api-ai-squad tem. É a
> incógnita **U3** da spec se materializando, e ela se materializou **localmente**, não
> no CI. O `pip install` não quebrou (ao contrário do previsto em U3: `pydantic-core` já
> resolve em wheel para 3.14), então a falha foi **silenciosa** — o modo mais caro.
>
> **Consequência:** os 55% / 4949 statements desta seção foram medidos em 3.14.3. O número
> autoritativo é o do CI — **56% / 5114 statements em Python 3.13** (ver P3 abaixo), que é
> o interpretador que o serviço realmente usa em produção. Mesma quantidade de linhas não
> cobertas nos dois (2231); o total difere porque as duas versões contam statements de
> forma diferente.
>
> A conclusão de L1 (o script gera o XML e não derruba o build) **continua válida** — ela
> não depende da versão. O que não vale é o **número**.

### L2 — `relative_files` (sem caminho absoluto no XML)

```
$ grep -c 'filename="' coverage.xml
65
$ grep -c '/Users' coverage.xml
0
$ grep -o '<source>[^<]*</source>' coverage.xml
<source>src</source>
```

65 arquivos indexados, `<source>` relativo, zero ocorrências de caminho absoluto do host.
`[tool.coverage.run]` no `pyproject.toml` funciona como projetado.

**✅ L2 PASSOU.**

### L3 — YAML do buildspec parseia, 4 fases

```python
>>> yaml.safe_load(open('buildspec.yml'))
version: '0.2'
phases: ['install', 'pre_build', 'build', 'post_build']
secrets-manager: {'SONAR_TOKEN': 'sonar/auth:SONAR_TOKEN', 'SONAR_URL': 'sonar/auth:SONAR_URL'}
runtime-versions: {'python': '3.13', 'nodejs': '24'}
```

Tipos corretos (`'3.13'`, `'24'` como string, não float). `secrets-manager` presente —
crítico porque `environmentVariables` da definição do projeto está vazio (medido via
`batch-get-projects`).

**✅ L3 PASSOU.**

### L4 — Guarda `sonar-buildspec-check.mjs`, com mutação

**Execução limpa (3 alvos + self-test):**

```
[sonar-buildspec-check] 33/33 OK em 3 alvo(s).
[self-test] 18/18 OK.
```

**Mutações aplicadas contra `apps/api-personas-sinteticas-quali/{buildspec.yml,sonar-project.properties}`,
uma de cada vez, revertidas logo após:**

| # | Mutação                                                          | Esperado | Obtido | Resultado |
|---|-------------------------------------------------------------------|----------|--------|-----------|
| M1 | Acrescenta `-Dsonar.qualitygate.wait=true` na linha do scanner   | reprova  | `FALHA qualitygate.wait ausente do comando`, exit 1 | ✅ |
| M2 | Remove o pin (`npm install -g sonar-scanner` sem versão)         | reprova  | `FALHA install ... sem pin` + `FALHA binario ... versao indeterminada`, exit 1 | ✅ |
| M3 | Remove o `cd apps/api-personas-sinteticas-quali` antes do scanner | reprova  | `FALHA cd ... antes do scanner`, exit 1 | ✅ |
| M4 | Remove a linha do `test-coverage.mjs`                            | reprova  | `FALHA cobertura gerada antes do scanner`, exit 1 | ✅ |
| M5 | Corrige a grafia da chave só no `.properties` (`Plataform`→`Platform`) | **passa** (ver nota) | exit 0 | ✅ — comportamento correto |
| M6 | Acrescenta `sonar.qualitygate.wait=true` no `.properties`        | reprova  | `FALHA qualitygate.wait ausente do .properties`, exit 1 | ✅ |

**Nota sobre M5:** não é uma lacuna da guarda. A chave **efetiva** é a que está na linha
de comando (`-D` vence o arquivo — mesmo mecanismo do api-ai-squad, ver `chaveEfetiva()`
em `sonar-buildspec-check.mjs`). Uma divergência isolada no `.properties` é inofensiva
*enquanto* o `-D` continuar na CLI, exatamente como o comentário de R2.4 da spec prevê.
A guarda testa o que importa — o valor que o Sonar realmente usa — não o arquivo isolado.

**Arquivos restaurados e conferidos com `diff` contra o original após cada mutação e ao
final da rodada — nenhum resíduo.**

**✅ L4 PASSOU.** Critério de aceite validado por mutação, não por amostra de 1
(`feedback_criterio_aceite_amostra_de_um`).

---

## Verificação em produção — primeiro build depois do merge em `homolog`

**MRs:** !278 (`fix/...` → `develop`) e !279 (`develop` → `homolog`), ambas mergeadas em
03/08/2026.
**Build:** `API-PERSONAS:886ad6a4-bfc2-4a62-b932-f174dd8143d9`, iniciado 03/08 14:45:33 BRT
**Commit:** `8172b4d9` (HEAD de `homolog`)
**`source.buildspec` resolvido:** `apps/api-personas-sinteticas-quali/buildspec.yml` ✅

### Fases

| Fase               | Status      | Duração |
| ------------------ | ----------- | ------- |
| `SUBMITTED`        | `SUCCEEDED` | 0s      |
| `QUEUED`           | `SUCCEEDED` | 1s      |
| `PROVISIONING`     | `SUCCEEDED` | 33s     |
| `DOWNLOAD_SOURCE`  | `SUCCEEDED` | 5s      |
| `INSTALL`          | `SUCCEEDED` | 84s     |
| `PRE_BUILD`        | `SUCCEEDED` | **83s** |
| `BUILD`            | `SUCCEEDED` | 32s     |
| `POST_BUILD`       | `SUCCEEDED` | 11s     |
| `UPLOAD_ARTIFACTS` | `SUCCEEDED` | 2s      |
| `FINALIZING`       | `SUCCEEDED` | 0s      |

**`buildStatus` = `SUCCEEDED`**, 251s no total.

### Critérios

- [x] **A1** `DOWNLOAD_SOURCE` = `SUCCEEDED` (5s) e `Phases found in YAML: 4`.
      ```
      YAML location is /codebuild/output/src1687937615/src/apps/api-personas-sinteticas-quali/buildspec.yml
      Phases found in YAML: 4
      ```
      **Era este o modo de falha que a feature existia para evitar** — o `YAML_FILE_ERROR`
      nunca chegou a acontecer neste projeto.

- [x] **A2** Runtimes selecionados por seleção manual:
      ```
      Selecting 'python' runtime version '3.13' based on manual selections...
      Selecting 'nodejs' runtime version '24' based on manual selections...
      Running command pyenv global $PYTHON_313_VERSION
      ```

- [x] **A3** Suíte rodou e o XML foi gerado:
      ```
      Creating venv with python3.13...
      2 failed, 202 passed, 78 deselected, 22 warnings in 7.63s
      TOTAL   5114   2231    56%
      Coverage XML written to file coverage.xml
      [test-coverage] ⚠️  a suíte falhou, mas a cobertura FOI gerada — seguindo.
      ```
      As 2 falhas são as mesmas pré-existentes de `test_config.py` medidas localmente, e
      **não derrubaram o build** — R3.5 e a guarda de mtime funcionaram como projetado.

- [x] **A4** Sem `No report was found` e sem gate reprovando:
      ```
      INFO: Sensor Cobertura Sensor for Python coverage [python]
      INFO: Parsing report '.../apps/api-personas-sinteticas-quali/coverage.xml'
      INFO: Sensor Cobertura Sensor for Python coverage [python] (done) | time=338ms
      INFO: ANALYSIS SUCCESSFUL, .../dashboard?id=Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali
      INFO: EXECUTION SUCCESS
      ```
      Nenhuma linha `QUALITY GATE STATUS` no log — a flag continua ausente (R4.1).

- [x] **A5** `PRE_BUILD` = `SUCCEEDED` (83s). **É a fase que morria desde 30/07** com
      `sonar-scanner ... Reason: exit status 1`.

- [x] **A6** `BUILD` (32s) e `POST_BUILD` (11s) = `SUCCEEDED` — `docker build`,
      `docker push` e `imagedefinitions.json` na raiz.

- [x] **A7** Deploy ECS concluído. Execução `9e54d409-0cc7-4644-baf8-42723178b002` =
      **`Succeeded`**, estágio `deploy` fechado 03/08 14:57:46 BRT:
      ```
      Cluster: Aira-Cluster  service: AIRA-PERSONAS-SERVICE  status: FINISHED
      ```
      **O api-personas voltou a ser entregue em dev.** Última entrega bem-sucedida antes
      desta: 27/07 18:21 — 7 dias de deploy parado (primeiro pelo quality gate, depois
      pelo ponteiro sem arquivo).

- [x] **A8** Cobertura publicada: **56%** (5114 statements, 2231 não cobertas), no projeto
      `Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali`. Antes desta feature o painel
      publicava **0,0%**.
      > **U5 RESOLVIDA:** o modo de falha silencioso que a spec temia — relatório presente,
      > 0,0% publicado, por caminho absoluto no XML — **não ocorreu**. O
      > `relative_files = true` resolveu no CI exatamente como resolveu localmente, e o
      > `Sensor Cobertura` parseou o arquivo em 338ms.

- [x] **A9** Artefato sem `.venv`: o objeto S3
      `codepipeline-.../API-PERSONAS/BuildArtif/Vuwu4O6` tem **10,43 MB**.
      Um `.venv` com as ~20 dependências deste serviço passa de 300 MB, então o
      `artifacts.exclude-paths` (R6.1) está fazendo efeito. *Evidência por tamanho, não por
      listagem do conteúdo.*

- [x] **A10** A guarda rodou **dentro do CI**, na fase `install`, e passou:
      ```
      Running command node scripts/dev/sonar-buildspec-check.mjs --target=api-personas
        OK    cobertura gerada antes do scanner — node scripts/test-coverage.mjs
        OK    reportPaths de cobertura declarado no .properties — sonar.python.coverage.reportPaths=coverage.xml
      [sonar-buildspec-check] 11/11 OK em 1 alvo(s).
      ```
      R5.4 confirmado: não bloqueante, mas visível no log exatamente onde uma regressão
      passaria a doer.

---

## Achados do primeiro build

**P1 — O pin do scanner funcionou.** `npm install -g sonar-scanner@3.1.0` instalou em 16s e
o `command -v sonar-scanner` não disparou o aviso. O `exit 127` que derrubou o `API-SQUAD`
em 31/07 não se repetiu (R2.5 / R2.6).

**P2 — U3 se materializou, mas do lado LOCAL.** No CI, `Creating venv with python3.13...` —
o `findSystemPython()` achou o 3.13 correto porque o `runtime-versions` o colocou no PATH.
Na máquina de desenvolvimento, o mesmo código caiu silenciosamente em Python 3.14.3 (ver a
correção em L1). **A ausência de guarda de versão no `venv-utils.mjs` deste serviço é dívida
real** — candidata à próxima onda, como a spec já previa.

**P3 — Cobertura do CI (56%) ≠ da máquina (55%), e a autoritativa é a do CI.**

| Ambiente | Python | Statements | Não cobertas | Cobertura |
| -------- | ------ | ---------- | ------------ | --------- |
| Local    | 3.14.3 | 4949       | 2231         | 55%       |
| **CI**   | **3.13** | **5114** | **2231**     | **56%**   |

Mesmas 2231 linhas não cobertas nos dois; o total difere porque as versões contam
statements de forma diferente. **A linha de base deste serviço é 56%**, medida em 3.13 —
que é o interpretador do Dockerfile e do runtime.

**P4 — A suíte rodou 2× mais rápido no CI** (7,63s contra 15,75s local), e U4 (duração /
memória) não se materializou: `PRE_BUILD` inteiro levou 83s, contra um timeout de 60 min.

---

## Resultado final

**✅ Feature concluída e verificada em produção.** Os 10 critérios de aceite passaram.

| | Antes | Depois |
| --- | --- | --- |
| Deploy do `api-personas` | parado desde **27/07** (gate, depois ponteiro sem arquivo) | ✅ entregue 03/08 14:57 |
| Buildspec | inline na definição do CodeBuild | ✅ arquivo versionado no repo |
| Cobertura no painel Sonar | **0,0%** | ✅ **56%** |
| Suíte no CI | nunca rodava | ✅ 204 testes, 7,63s |
| Guarda contra regressão | 2 alvos | ✅ 3 alvos, 33/33 |

**Pendências que esta feature deliberadamente não resolveu:**

1. **Dívida `venv-utils.mjs`** (P2): falta a guarda `REQUIRED_MINOR` que o api-ai-squad
   tem. Custou uma medição local errada nesta própria verificação.
2. **Quality gate segue desligado** (R4.1), por decisão. Volta quando as condições
   passarem.
3. **`API-APP`, `API-AUTH` e `API-GATEWAY`** (B2 da spec) seguem com ponteiro para arquivo
   inexistente desde 31/07. **O próximo build de cada um vai morrer em
   `DOWNLOAD_SOURCE`** — exatamente o que este build provou ser o modo de falha. A receita
   está validada de ponta a ponta e é replicável.
