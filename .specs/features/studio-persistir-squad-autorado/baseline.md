# Baseline dos portões — T0

Medida em `develop` @ `b0d59d02`, árvore limpa (só `.specs/features/studio-persistir-squad-autorado/`
como untracked), **antes** de qualquer edição de código.
Node v24.15.0 (`.nvmrc` = 24.15.0), pnpm 9.15.9.

Data: 2026-09-23.

> Ela existe porque **nenhum dos três portões está verde hoje**. Sem esta lista, qualquer
> vermelho depois vira discussão sem prova. O critério de aceite de T14 é **igualdade com
> esta lista**, não "suíte verde".

---

## `pnpm --filter api-ai-squad test` — 🔴 VERMELHO

```
17 failed, 1625 passed, 286 skipped, 15 warnings in 75.43s
```

`ruff check src` passou (ele aborta o gate antes do pytest, `scripts/test.mjs:21-27`).

### As 17 falhas, nome a nome

```
tests/test_llm_usage_payload.py::test_identidade_usa_slots
tests/test_llm_usage_triagem.py::test_catalogo_vazio_e_502_sem_gastar_llm_nem_publicar[v1]
tests/test_llm_usage_triagem.py::test_catalogo_vazio_e_502_sem_gastar_llm_nem_publicar[v2]
tests/test_llm_usage_triagem.py::test_coleta_desligada_nao_muda_a_resposta[v1]
tests/test_llm_usage_triagem.py::test_coleta_desligada_nao_muda_a_resposta[v2]
tests/test_llm_usage_triagem.py::test_correlation_e_proprio_de_cada_chamada[v1]
tests/test_llm_usage_triagem.py::test_correlation_e_proprio_de_cada_chamada[v2]
tests/test_llm_usage_triagem.py::test_o_escopo_vive_na_thread_do_pool[v1]
tests/test_llm_usage_triagem.py::test_o_escopo_vive_na_thread_do_pool[v2]
tests/test_llm_usage_triagem.py::test_provider_fora_e_502_com_mensagem_opaca_e_zero_eventos[v1]
tests/test_llm_usage_triagem.py::test_provider_fora_e_502_com_mensagem_opaca_e_zero_eventos[v2]
tests/test_llm_usage_triagem.py::test_sub_fora_do_formato_publica_o_evento_sem_autor[v1]
tests/test_llm_usage_triagem.py::test_sub_fora_do_formato_publica_o_evento_sem_autor[v2]
tests/test_llm_usage_triagem.py::test_triagem_publica_um_evento[v1]
tests/test_llm_usage_triagem.py::test_triagem_publica_um_evento[v2]
tests/v2/test_config_ancoras.py::test_as_ancoras_de_diretorio_resolvem_na_raiz_do_app
tests/v2/test_config_ancoras.py::test_o_timing_grava_em_data_do_app
```

### Causa (apurada, não suposta)

- **15 de `test_llm_usage_triagem.py`** → todas `401 {"detail":"Tenant não determinado"}`
  onde o teste espera 200. O teste manda **só** `x-user-sub` (`_headers()`,
  `tests/test_llm_usage_triagem.py:180-181`), e `get_resolved_tenant_id` resolve o tenant
  consultando o diretório de usuários. É o bloqueio de `develop` já registrado em memória
  (conflito do `feat_token` com a resolução de tenant).
- **`test_identidade_usa_slots`** → `TypeError: super(type, obj): obj (instance of
  UsageIdentity) is not an instance or subtype of type (UsageIdentity)` — artefato de
  recarga de módulo, a classe foi redefinida.
- **2 de `tests/v2/test_config_ancoras.py`** → âncoras de diretório resolvendo fora da
  raiz do app.

### ⚠ Consequência direta para T7 e T9

As rotas novas usam **a mesma** `get_resolved_tenant_id`. O teste offline delas **não**
pode se contentar com `x-user-sub`: tem de instalar o dublê pelo seam
`main.app.dependency_overrides[tenant.get_user_directory] = lambda: DirectoryFake()`,
que é como `tests/test_routes_sessions_tenant.py:99` e `tests/test_tenant_resolucao.py:63`
fazem — e por isso esses passam.

**Nenhuma das 17 será consertada nesta entrega** (é outro assunto, e a fronteira de
tamanho manda um assunto por entrega). Elas só não podem aumentar.

---

## `pnpm --filter web typecheck` (`tsc --noEmit`) — 🟢 VERDE

`EXIT=0`, zero erros.

## `npx tsc -b` (o que o **pipeline** roda, e que não é o mesmo comando) — 🟢 VERDE

`EXIT=0`, zero erros. Medido à parte de propósito: o buildspec do front roda `tsc -b`,
não `--noEmit`, e um erro "de baseline" no `-b` derruba o build.

---

## `pnpm --filter web test` (vitest run) — 🔴 VERMELHO

```
Test Files  2 failed | 345 passed (347)
     Tests  3 failed | 4377 passed (4380)
  Duration  311.11s
```

### As 3 falhas

```
src/features/aira-squad/library/SquadSessionCard.test.tsx
  › mostra a receita como subtítulo, em forma legível
  › SquadSessionCard — status em sentence case (R-08) › o subtítulo com a receita continua na tela

src/features/aira-squad/studio/compose/ComposeView.test.tsx
  › o avatar escolhido na biblioteca sobrevive ao Salvar
```

### ⚠ Consequência direta para T13

`ComposeView.test.tsx` **já entra vermelho em 1 teste** (`o avatar escolhido na
biblioteca sobrevive ao Salvar`). O critério de T13 ("zero edição, zero regressão")
compara contra **1 falha**, não contra zero. Se ao fim houver 1 falha e for esta, está
igual à baseline; qualquer outra é regressão minha.

O arquivo tem 85 testes e roda **sem** `AuthProvider`/`TenantProvider` no `renderCompose`
(`ComposeView.test.tsx:175-195`) — que é o motivo de o desenho publicar o `ProporSquad`
por contexto com valor default em vez de um hook de auth.

---

## `-m pg` (integração com Postgres)

Não medido nesta máquina ainda — exige `AI_SQUAD_TEST_DB` apontando para um Postgres
local (a fixture `prepared_db` **falha**, não pula, se a URL for de RDS:
`conftest.py:20-24`). A verificar antes de T2.

---

# ⚠ ADENDO (medido em 23/09, depois da T11): a suíte do web NÃO é determinística

A baseline de "3 falhas" acima é **uma amostra**, não um número estável. Duas execuções
de `pnpm --filter web test` **no mesmo commit**, sem uma linha de código entre elas:

| Execução | Arquivos com falha | Testes com falha |
| --- | --- | --- |
| baseline (T0) | 2 | **3** |
| depois da T11, rodada 1 | 3 | **8** |
| depois da T11, rodada 2 | 6 | **15** |

Varia 5×. E não é só o número: o CONJUNTO muda. Só 7 dos 15 falham nas duas rodadas.

Seis arquivos aparecem em alguma rodada:
`AgentsExplorer`, `SquadSessionCard`, `ComposeView`, `DeliverableView`, `PlanContent`,
`KnowledgeExplorer`.

**E o sinal decisivo:** `ComposeView.test.tsx` + `PlanContent.test.tsx` rodados
**isolados** dão **127/127**, incluindo `o avatar escolhido na biblioteca sobrevive ao
Salvar` — que falha na suíte cheia e falhava já na baseline. O inverso também ocorre:
testes que passam na suíte cheia de uma rodada falham na seguinte.

Nada disso é causado por esta feature: na medição acima, os únicos arquivos novos
(`studio-payload.ts`, `studio-api.ts`) **não são importados por ninguém** — verificado
por `grep` em todo o `src/`.

## Consequência para o critério de aceite (T13)

O critério original — "comparar contra 1 falha em `ComposeView.test.tsx`" — é
**inutilizável**, e nos dois sentidos: aprovaria uma regressão que a oscilação mascarou,
e barraria trabalho correto numa rodada azarada.

Critério que passa a valer:

1. **Determinístico:** `pnpm --filter web test -- --run <arquivo>` nos arquivos tocados.
   Isolados, o resultado é estável — é ele que decide se houve regressão.
2. **Agregado:** a suíte completa serve para ver se algum arquivo NOVO entrou na lista
   dos seis instáveis; não para contar falhas.
3. `typecheck` e `tsc -b` seguem determinísticos e valem como portão duro (zero erros).

## O que NÃO foi feito, e por quê

A instabilidade não foi investigada nem corrigida: é assunto próprio, com causa própria
(a suspeita imediata é contenção/estado compartilhado entre arquivos sob a concorrência
do vitest), e misturá-la a esta feature quebraria a regra de um assunto por entrega.
Fica registrada aqui para que o próximo a ler um vermelho do web não o leia como
regressão sem antes isolar o arquivo.
