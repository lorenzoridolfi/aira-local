# Tarefas — buildspec versionado do api-ai-squad

6 tarefas. T1–T4 são executáveis daqui. **T5 e T6 dependem da infra** e não são
verificáveis desta máquina.

Legenda: `[P]` = paralelizável.

## Estado — 31/07/2026

| Tarefa | Status       | Evidência                                                                                                            |
| ------ | ------------ | -------------------------------------------------------------------------------------------------------------------- |
| T1     | ✅ feito     | `buildspec.inline-vigente.json`, sem `qualitygate.wait`                                                              |
| T2     | ✅ feito     | gate do diff estruturado **PASSOU**: 20/20 comandos do inline mantidos, 3 acréscimos previstos, `artifacts` idêntico |
| T3     | ✅ feito     | `scripts/dev/sonar-buildspec-check.mjs` — self-test 5/5, execução 8/8, **provado por mutação** no arquivo real       |
| T4     | ✅ feito     | `solicitacao-infra.md`                                                                                               |
| T5     | 🔒 bloqueado | depende da infra + merge em `homolog`                                                                                |
| T6     | 🔒 bloqueado | depende da T5                                                                                                        |

**Descoberta que mudou a T4:** o `API-SQUAD` é gerenciado pela stack
`AiraPlatformDevStack` (logical-id `AiraSquadBuildProject29D75030`), cuja fonte IaC **não
está neste monorepo**. Pior: comparando `get-template` com `batch-get-projects`, a
**integração inteira com o Sonar é drift** — o template não tem a fase `install`, não tem
`env.secrets-manager` e não tem `sonar-scanner`. O pedido à infra passou a ser sobre a
fonte IaC, não sobre o console. Ver R5 na spec.

---

## T1 — Congelar o buildspec inline vigente [P]

**O quê:** salvar o buildspec inline que está aplicado hoje na AWS, como caminho de
rollback.

**Onde:** `.specs/features/buildspec-versionado-api-ai-squad/buildspec.inline-vigente.json`

**Como:**

```bash
export AWS_PROFILE=aws_aira_plataform
aws codebuild batch-get-projects --names API-SQUAD --region us-east-1 \
  --query 'projects[0].source.buildspec' --output text \
  | python3 -m json.tool > buildspec.inline-vigente.json
```

**Done when:** o arquivo existe, é JSON válido, e o comando do `sonar-scanner` dentro dele
**não** contém `qualitygate.wait` (é o estado pós-onda-1).

**Reuses:** nada.

**Req:** R1.4

---

## T2 — Escrever `apps/api-ai-squad/buildspec.yml`

**O quê:** o buildspec versionado, em YAML.

**Onde:** `apps/api-ai-squad/buildspec.yml` (arquivo novo)

**Depends on:** T1 (o inline é a base do diff)

**Conteúdo — o que tem de estar lá:**

| Item                                                                                      | Requisito        |
| ----------------------------------------------------------------------------------------- | ---------------- |
| `env.secrets-manager` com `SONAR_TOKEN` e `SONAR_URL` de `sonar/auth`                     | R1.2             |
| `install.runtime-versions: python: 3.13`                                                  | R2.1             |
| `install.runtime-versions: nodejs:` (≥ 20.11 efetivo)                                     | R2.2             |
| `install.commands: npm install -g sonarqube-scanner`                                      | R1.2             |
| `pre_build`: `cd apps/api-ai-squad`                                                       | R1.3             |
| `pre_build`: `rm -f coverage.xml`                                                         | R2.6             |
| `pre_build`: `node scripts/test-coverage.mjs \|\| echo "<aviso>"`                         | R2.3, R2.5       |
| `pre_build`: `sonar-scanner` **sem** `qualitygate.wait`, **com** `projectKey` e `sources` | R2.4, R3.1, R3.2 |
| `pre_build`: `cd ../../` + login ECR                                                      | R1.2             |
| `build`: `docker build` — verbatim do inline                                              | R1.2, R3.3       |
| `post_build`: push + `imagedefinitions.json` — verbatim                                   | R1.2, R4.2       |
| `artifacts`: `files: ['**/*']`, `name`, `discard-paths: no` — verbatim                    | R1.2             |
| `artifacts.exclude-paths`: `.venv` e `__pycache__`                                        | R4.1             |

**Done when:**

- `python3 -c "import yaml,sys; yaml.safe_load(open('apps/api-ai-squad/buildspec.yml'))"`
  passa
- Um diff estruturado contra `buildspec.inline-vigente.json` mostra **apenas** as adições
  previstas — `runtime-versions`, os 3 comandos novos do `pre_build` e o `exclude-paths`.
  Nenhum comando existente alterado.

**Gate:** o diff estruturado é o gate. Comparar YAML×JSON a olho não conta — carregar os
dois em Python e comparar as listas de comandos fase a fase.

**Req:** R1.1, R1.2, R1.3, R2.1–R2.6, R3.1–R3.3, R4.1, R4.2

---

## T3 — Guarda contra reintrodução do quality gate [P]

**O quê:** uma verificação automatizada de que `qualitygate.wait` não voltou ao buildspec
versionado nem ao `sonar-project.properties`.

**Onde:** `scripts/dev/sonar-buildspec-check.mjs`, ligado como `pnpm sonar:check-buildspec`.

> **Resolvido na execução:** a investigação não achou checklist para estender. As duas
> branches citadas têm **diff zero** contra `develop` (já integradas), e o que existe é um
> trecho de shell documentado dentro de `.specs/.../buildspec.patch.yml` — não um script.
> O monorepo também **não tem CI próprio** (sem GitHub Actions; o `.gitlab-ci.yml` está
> morto), então não há enforcement automático no merge: o script roda em code review e,
> de forma não bloqueante, na fase `install` do próprio buildspec.
>
> Sem lib de YAML no repo, a detecção reconhece **itens de lista** em vez de fazer parse
> completo — limite declarado no cabeçalho do script.

**Depends on:** T2

**Done when:** a verificação falha se alguém acrescentar `sonar.qualitygate.wait` a
qualquer um dos dois arquivos.

**⚠ Armadilha registrada:** a checagem tem de olhar o **comando**, não o arquivo inteiro.
Um comentário dizendo "qualitygate.wait REMOVIDO" daria falso positivo — a spec 009 já
tropeçou nisso e documentou a forma correta.

**Provado por mutação, não por leitura.** A armadilha é concreta: o `buildspec.yml` contém
`-Dsonar.qualitygate.wait=true` **dentro de um comentário de aviso**, e o
`sonar-project.properties` o menciona várias vezes. Um `grep` acusaria os dois. Verificado
em três níveis:

1. `--self-test`: 5 casos sintéticos (comentário com a flag → não vira comando; flag em
   comando real → detectada; aspas simples; propriedade comentada × ativa) — **5/5**
2. Execução real contra os arquivos, que contêm as decoys — **8/8 OK**
3. Mutação do arquivo real: flag inserida no comando do `sonar-scanner` → **`exit=1`**, e
   revertida em seguida

**Req:** R3.1

---

## T4 — Documento de solicitação à infra

**O quê:** o pedido de **uma única** alteração no CodeBuild `API-SQUAD`.

**Onde:** `.specs/features/buildspec-versionado-api-ai-squad/solicitacao-infra.md`

**Depends on:** T2

**Tem de conter:**

1. A mudança: `Source.BuildSpec` de conteúdo inline → `apps/api-ai-squad/buildspec.yml`
2. O caminho de aplicação **na fonte IaC** (CDK e CloudFormation puro)
3. **A ordem, em destaque:** o commit precisa estar em `homolog` ANTES da troca. Invertido,
   todo build falha com "buildspec file not found"
4. O rollback: restaurar o inline de `buildspec.inline-vigente.json` (T1)
5. Por que não pode ser feito por quem escreveu: `implicitDeny` em
   `codebuild:UpdateProject`, medido com `iam:simulate-principal-policy`
6. **O drift** (descoberto aqui): a análise do Sonar não existe no template implantado, com
   a tabela comparativa e a evidência em `buildspec.template-cfn.json`

> **Correção de rumo:** o item 2 originalmente pedia "o comando `update-project` pronto, e
> o caminho pelo console". Isso estava **errado** — o projeto é gerenciado por
> CloudFormation, e mudança pelo console vira drift revertido no próximo deploy da stack.
> Note que `detect-stack-resource-drift` **não ajuda** aqui: devolve
> `ValidationError: Drift detection is not supported` para `AWS::CodeBuild::Project`. A
> comparação tem de ser `get-template` × `batch-get-projects`.

**Reuses:** o formato de `.specs/quick/009-.../solicitacao-infra.md`, que já existe e já
foi usado com sucesso nesta mesma conta.

**Done when:** o documento existe e o comando de aplicação foi conferido contra a saída
real de `batch-get-projects`.

**Req:** R1.5

---

## T5 — 🔒 Aplicação (infra) e primeira execução

**Bloqueada por permissão.** Não executável desta máquina.

**Depends on:** T4 + merge do commit em `homolog`

**O quê:** infra aplica; alguém dispara o pipeline `API-SQUAD`.

**Done when:** existe um build novo, com ID, para conferir na T6.

**Req:** —

---

## T6 — 🔒 Verificação dos critérios de aceite

**Depends on:** T5

**Onde:** `.specs/features/buildspec-versionado-api-ai-squad/verificacao.md`

**O quê:** conferir A1–A7 contra o build real e **medir as incógnitas** que a spec deixou
declaradas:

- **U1** — quantas falhas a suíte dá no CI (a baseline local de 22 é atribuída a corpus
  ausente _na máquina de dev_; o `crew_data/` está no git). Registrar o número medido.
- **U2** — duração da fase `PRE_BUILD` contra o timeout de 60 min, em
  `BUILD_GENERAL1_SMALL`.
- **U3** — se a cobertura publicada é > 0%. É o critério que prova o `relative_files` do
  `.coveragerc` contra o base dir do CI. Se der 0,0% **com** o `coverage.xml` presente, o
  problema é resolução de caminho, e o log traz `Could not resolve N file paths`.

**Done when:** os 7 critérios estão marcados com evidência (ID de build, trecho de log,
número do painel) — não com "deve funcionar".

**Req:** A1–A7

---

## Ordem de execução

```
T1 ─┐
    ├─→ T2 ─┬─→ T3
T3'─┘       └─→ T4 ─→ [merge homolog] ─→ T5 🔒 ─→ T6 🔒
```

T1 e a investigação da T3 podem ir em paralelo. T5/T6 saem da mão de quem implementa.

## Fora de escopo — registrado para não virar surpresa

- Reativar o quality gate (aqui ou em qualquer projeto)
- Os outros 5 CodeBuild com o mesmo problema — a abordagem replica, o pedido foi o squad
- Unificar as chaves de projeto local × remota do Sonar
- Tratar os 63 issues HIGH da baseline
