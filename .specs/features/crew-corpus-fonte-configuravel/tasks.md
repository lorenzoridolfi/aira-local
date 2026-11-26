# Origem do corpus configurável por flag — Tasks

**Design:** `.specs/features/crew-corpus-fonte-configuravel/design.md`
**Spec:** `.specs/features/crew-corpus-fonte-configuravel/spec.md`
**Status:** ✅ **16/16 concluídas** · mergeada com o `develop` pós-prefetch
**Branch:** `feat/crew-corpus-fonte-configuravel` (13 commits, não pushada — MR a abrir)

---

## Status por task

| Task | Status | Commit |
|---|---|---|
| T1 baseline | ✅ default (22 IDs) · ⛔ pg (B-2) | `d6eca059` (baseline.txt) |
| T2 `corpus_contract` | ✅ | `37fc8269` |
| T3 env + validação de pastas | ✅ | `01a81308` |
| T4 promoção para `src/` | ✅ | `12f94ada` |
| T6 despacho no loader | ✅ | `caee4b4f` |
| T8 fixtures viram flag | ✅ | `caee4b4f` |
| T9 `corpus_files` fail-loud | ✅ | `caee4b4f` |
| T5 porta `corpus_source` | ✅ | `02d43de2` |
| T7 consumidores do loop | ✅ | `02d43de2` |
| T10 contrato anti-drift | ✅ | `dcbe1ab1` |
| T11 log de boot | ✅ | `dcbe1ab1` |
| T14 não-vazamento × 2 origens | ✅ | `6cb88be2` |
| T15 docs + distribuição da chave | ✅ **completa** — secrets semeados (ver "Distribuição da chave") | `01a81308`, `6cb88be2` |
| T12 CORE-09 nos dois sentidos | ✅ | `e95afe0c` |
| T13 paridade banco × arquivo | ✅ — **achou um bug real** | `e95afe0c` |
| T16 UAT em container | ✅ (1 ressalva) | — |

**Gate default ao fim:** 22 falhas, **mesmos IDs** do baseline; 504 → 621 passes
(117 testes novos).

### Desvios do plano, e por quê

1. **T9 foi executada antes de T5/T6** (o plano a punha depois). O despacho não pode
   apontar para funções que ainda não têm a assinatura final: `load_dossier_parts` e
   `load_visual_bundle` só existem no adaptador de arquivo depois do endurecimento. Na
   ordem original, o T8 quebraria ~40 arquivos de teste.
2. **T6, T8 e T9 saíram num commit só.** Endurecer o adaptador quebra as fixtures, e as
   fixtures só podem virar flag depois de o despacho existir. Separá-las produziria
   commits intermediários que não passam no gate — o oposto do que o commit atômico serve.
3. **T3 acabou tocando `scripts/dev/provision-aws.mjs`**, fora do seu "Where". Quem
   exigiu foi o gate: `test_provision_parity` liga `config.py` ao bootstrap e falhou
   sozinho. Sem isso, `pnpm bootstrap` deixaria de subir o ambiente local.
4. **Um teste existente foi reescrito**: `test_load_dossier_missing_is_failsoft` →
   `..._is_fail_loud`. Ele codificava exatamente o comportamento que a decisão D-2
   inverteu. Não é teste consertado para passar: é comportamento mudado por decisão do
   usuário, com o teste seguindo.
5. **O teste de contrato (T10) achou uma divergência real** antes de qualquer UAT:
   `load_visual_bundle(rel)` no arquivo × `(path)` no banco. Chamada por keyword
   quebraria em uma das origens, e a suíte (que roda em `db`) nunca veria.

### Verificação de campo possível sem Docker

Modo `files` exercitado ponta a ponta com `db.db_call` substituído por uma função que
levanta: boot, `list_squads` (6 times), `load_squad`, `load_agent`, `load_dossier`
(6050 chars), `load_recipe` (7 fases) e `load_visual_bundle` (6 templates) — **nenhuma
leitura tocou o banco**. É o que o T16 provaria em container; falta a prova no artefato
de deploy real.

---

## Blockers

### B-1 ✅ RESOLVIDO — merge com `feat/squad-progresso-fase-e-prefetch` feito

A branch do prefetch mergeou no `develop` (`21345c89`) e o merge foi integrado aqui
(`4bcfb25e`). O que ela mudou e como ficou:

| Mudança lá | Resolução |
|---|---|
| As 7 funções por entidade do `engine/loader` foram REMOVIDAS; entrou `load_run_bundle` (1 travessia, 6 `fetch_*` numa sessão) | O despacho de origem subiu de altura: era um `if` por leitura, virou um `if` na entrada do bundle. O invariante "1 travessia por run" no modo `db` fica intacto |
| `VisualBundle` mudou para `engine.models` | Seguimos o develop (é tipo de domínio). `corpus_contract` guarda só `CorpusNotFound` + `format_dossier_parts` |
| `fetch_dossier_parts` formata o dossiê inline | Passou a usar `format_dossier_parts` — o formato continua sendo um só nas duas origens |
| `tests/corpus_files.run_bundle_from_files`, um espelho manual do bundle de arquivo | **Promovido para `src/`**. O aviso que ela carregava ("se esta montagem divergir da do banco, o teste passa e a produção quebra") perdeu o objeto: produção e teste percorrem o mesmo código |

**Descoberta do merge, e o requisito que ela criou:** o `RunBundle` mistura corpus com
estado de SESSÃO (`done_artifacts`, `adjustments`). A flag não alcança o segundo. Em modo
arquivo, uma run nova faz **zero** travessias, mas uma **retomada faz uma** — e só para ler
a sessão. Esquecer isso deixaria a retomada quebrada em modo arquivo de forma silenciosa,
porque a run nova continuaria funcionando.

**Gate após o merge:** 22 falhas, mesmos IDs do baseline do `develop` pós-merge
(`base2_ids`); 576 → 676 passes.

### B-2 ✅ RESOLVIDO — os dois gates rodaram

Espaço liberado no Docker; `aira-postgres` no ar e `aira_ai_squad_test` criado.

| Gate | Baseline | Depois |
|---|---|---|
| default | 22 falhas / 576 passes | 22 falhas (**mesmos IDs**) / 676 passes |
| `-m pg` | 7 falhas / 136 passes | 7 falhas (**mesmos IDs**) / 181 passes |

Isso também executou, pela primeira vez, o `test_pg_loader.py` que a spec do prefetch
reescreveu sem nunca ter rodado.

---

## O que o T13 encontrou

A paridade falhou na primeira execução, e não por defeito do teste: **`load_rubric` do modo
arquivo devolvia o frontmatter YAML junto com a rubrica.**

O banco guarda `crew_methods.body` (a ingestão já separou); o arquivo fazia `f.read()` cru.
Efeito: a MESMA rubrica chegava diferente ao quality-gate conforme a origem — em modo
arquivo, o verificador recebia sete linhas de metadado de ingestão (`name:`, `type:`,
`kind:`, `description:`, `sources:`) como se fossem critério de qualidade. Nada quebrava;
o gate simplesmente avaliava outra coisa.

Corrigido com `corpus.parser.parse_method`, o mesmo parser da ingestão — como o dossiê já
fazia. **Nenhum teste sem banco pegaria isto**: só comparando as duas origens lado a lado.

---

## T16 — UAT em container

| Verificação | Resultado |
|---|---|
| `crew_data/` e `data/squads/` na imagem (CSRC-14) | ✅ 10 receitas, 23 agentes, 6 manifestos |
| Sem a env → container morre citando a chave | ✅ `ConfigError: CREW_CORPUS_SOURCE: obrigatória (ausente ou vazia)` |
| `=files` → boot + `RunBundle` completo com `db_call` armado para levantar | ✅ 5 agentes, dossiê de 6050 chars, rubrica de 2699 chars **sem frontmatter**, readout — zero conexão |
| `=db` → boot e log corretos | ✅ `corpus=banco (schema crew, tabelas crew_*)` |

**Ressalva declarada:** não rodei uma sessão completa em modo `db` DENTRO do container. O
secret `local/aira/app` do LocalStack tem `DATABASE_URL` apontando para o **RDS de dev**, e
subir o app contra ele seria escrever no banco de dev a partir de uma UAT. O modo `db` já
está coberto pelo gate `-m pg` inteiro, que roda contra banco descartável.

**Achado operacional:** o secret local **não tem** `CREW_CORPUS_SOURCE` — foi o que o teste
(a) provou. O `provision-aws.mjs` já a semeia, mas o secret existente precisa ser
re-provisionado (`pnpm bootstrap`). É a confirmação empírica da ordem de implantação:
secret primeiro, imagem depois.


---

## Distribuição da chave `CREW_CORPUS_SOURCE` (fecha o T15)

| Onde | Estado | Como |
|---|---|---|
| `.env.example` do app | ✅ documentada, com os dois valores | commit `6cb88be2` |
| `scripts/dev/provision-aws.mjs` | ✅ semeia `db` | commit `01a81308`. Cadeia verificada: `pnpm infra:bootstrap` → `bootstrap-local.mjs:325` → `provisionAws()` → `upsertSecret('local/aira/app')`. `pnpm infra:provision` chama o script direto |
| `.env` local do `api-ai-squad` | ✅ `CREW_CORPUS_SOURCE=db` | arquivo gitignored; feito nesta máquina. **Cada dev precisa fazer o mesmo** — sem a chave (no `.env` ou no secret) o serviço não sobe |
| Secret do ministack (`local/aira/app`) | ✅ 121 → 122 chaves | update cirúrgico: só a chave nova, nenhuma outra alterada |
| **Secret real `dev/aira/app`** | ✅ **128 → 129 chaves** | `put_secret_value` com verificação: novas=`{CREW_CORPUS_SOURCE}`, perdidas=nenhuma, alteradas=nenhuma. Versão `a6db5ab3` (`AWSCURRENT`); a anterior `813ddbf0` ficou em `AWSPREVIOUS` — rollback é promover o stage de volta |

**Valor gravado: `db`** — preserva exatamente o comportamento de hoje. A task de dev que está
no ar roda a imagem ANTIGA, que não exige a env, então nada muda para ela; quando a imagem
nova subir, a chave já estará lá.

**A ordem crítica está satisfeita:** secret primeiro (feito), imagem depois (a fazer). O
inverso derrubaria a task no boot com `ConfigError` nomeando a chave — reproduzido na UAT.

### RDS dev: nada a fazer

Zero migration nesta feature (`git diff develop..HEAD -- alembic/` vazio). A única
dependência de banco é a que já existia: o corpus ingerido, presente no RDS dev desde a
spec `crew-data-corpus-entidades`.
