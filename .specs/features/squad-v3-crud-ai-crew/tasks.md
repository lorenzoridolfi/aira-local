# CRUD v3 do corpus `ai_crew`: tarefas

Branch: `feat/squad-v3-crud-ai-crew` (a partir de `develop`). Um commit por tarefa.
Gate default: `cd apps/api-ai-squad && .venv/bin/pytest -q`
Gate pg: `cd apps/api-ai-squad && .venv/bin/pytest -q -m pg <arquivos da tarefa>`. A suíte
`-m pg` inteira roda só na T11, porque leva de 10 a 22 min.

```
T0 → T1 → T2 ─┬→ T3 ─┬→ T5 [P] agents   ─┐
              │      ├→ T6 [P] methods  ─┤
              └→ T4 ─┼→ T7 [P] dossiers ─┼→ T9 → T10 → T11
                     └→ T8 [P] squads   ─┘
```

---

### T0: baseline em worktree limpo
- **O quê:** registrar em `baseline.md` as falhas da suíte default e da `-m pg` em `develop`,
  num worktree limpo e com o 2º banco de teste.
- **Pronto quando:** `baseline.md` tem as contagens e a lista de nós que falham.

### T1: migration de arquivamento das 4 identidades
- **Onde:** `alembic/versions/<rev>_ai_crew_arquivamento.py`, `src/ai_crew/models.py` (`ArquivavelMixin`)
- **Pronto quando:** `archived_at`, `archived_by` e `ix_<ent>_ativo` existem em `expert`,
  `method`, `dossier` e `squad`. O ciclo upgrade → downgrade → upgrade passa. O cabeçalho da
  migration cita que ela substitui a `d1a4b7e92c05` (D-1, R-2).
- **Testes:** `test_pg_ai_crew_arquivamento_schema.py::test_colunas_nas_quatro_identidades`,
  `::test_indice_parcial_de_ativos`, `::test_downgrade_remove_sem_tocar_linhas`.

### T2: esqueleto da v3, auth e borda
- **Onde:** `src/v3/{__init__,auth,schemas}.py`, `src/v3/routes/_crud.py` (fábrica com handlers
  que ainda devolvem 501), os 4 módulos de rota, `main.py`
- **Pronto quando:** as 24 rotas estão montadas. 401 → 403 → 422 na ordem certa. Os `GET`
  aceitam quem não é admin.
- **Testes:** `test_routes_v3_borda.py::test_sem_sub_401[<24 rotas>]`,
  `::test_nao_admin_escrita_403[<16 rotas>]`, `::test_nao_admin_leitura_passa[<8 rotas>]`,
  `::test_chave_desconhecida_422[<4 POST>]`, `::test_slug_do_corpo_diferente_do_caminho_422`.

### T3: leitura (`leitura.py`) + scoping sem arquivados
- **Pronto quando:** `listar`, `ficha` e `id_ativo` funcionam nas 4 entidades.
  `experts_visiveis` e `experts_do_acervo` ignoram os arquivados (R18). Nenhum SQL de leitura
  seleciona `model` ou `quality_gate_judge_model`.
- **Testes:** `test_pg_ai_crew_leitura.py::test_lista_so_compartilhado_ativo[4 ent]`,
  `::test_ficha_arestas_por_slug[4 ent]`, `::test_versao_vigente_rascunho_quando_sem_publicada`;
  `test_pg_ai_crew_scoping.py::test_expert_arquivado_fora_do_universo`.

### T4: `uso.py` + `escrita.arquivar/restaurar`
- **Pronto quando:** R14–R17 valem na camada `ai_crew`, sem HTTP.
- **Testes:** `test_pg_ai_crew_uso.py::test_agente_sentado_em_squad_vigente`,
  `::test_agente_so_em_versao_antiga_nao_conta` (P-5), `::test_metodo_via_agente_e_via_squad`,
  `::test_dossie_via_fatia`, `::test_referenciador_arquivado_nao_conta`,
  `::test_squad_nunca_em_uso`.

### T5 [P]: agents (escrita + rotas)
- **Pronto quando:** R5–R13 e R22 valem para o agente. `model` é herdado e nunca é devolvido.
- **Testes:** `test_pg_routes_v3_agents.py::test_criar_v1_publicada`,
  `::test_slug_tomado_409`, `::test_slug_arquivado_409_sugere_restore`,
  `::test_put_cria_v2_e_v1_intacta`, `::test_put_igual_inalterado`,
  `::test_put_inexistente_404`, `::test_metodo_arquivado_422_nada_gravado`,
  `::test_model_herdado_e_ausente_da_resposta`, `::test_persona_so_na_ficha`,
  `::test_delete_em_uso_409_lista`, `::test_delete_livre_204_some_da_lista`,
  `::test_restore_200`, `::test_put_concorrente_nao_500`.

### T6 [P]: methods
- **Testes:** `test_pg_routes_v3_methods.py` com o mesmo roteiro da T5, mais
  `::test_kind_invalido_422` e `::test_visual_artifact_inexistente_422`.

### T7 [P]: dossiers
- **Testes:** `test_pg_routes_v3_dossiers.py` com o mesmo roteiro, mais
  `::test_fatias_versionadas_uma_a_uma`, `::test_fatia_omitida_422` (P-4) e
  `::test_editar_so_uma_fatia_nao_versiona_as_outras`.

### T8 [P]: squads
- **Testes:** `test_pg_routes_v3_squads.py` com o mesmo roteiro, mais
  `::test_membro_com_papel_inexistente_422`, `::test_agente_duplicado_422`,
  `::test_rascunho_da_carga_promovido_no_put` (R8),
  `::test_judge_model_herdado_e_ausente`, `::test_origin_panel_na_criacao_preservada_no_put`,
  `::test_squad_do_cliente_invisivel` (P-1).

### T9: `test_nao_vaza_llm.py` + docstrings
- **Pronto quando:** existe um caso novo que cobre as fichas da v3, e o docstring do pacote
  cita o R-3.

### T10: suíte default completa
- **Pronto quando:** as falhas estão contidas na baseline da T0 (comparação com `comm`, não por
  contagem).

### T11: suíte `-m pg` completa e smoke manual
- **Pronto quando:** as falhas estão contidas na baseline da T0. Smoke no Postgres local:
  `curl` com `x-user-sub` e `x-app-roles: mjv-admin` em
  `GET /squad/v3/agents` → `PUT` → `GET` → `DELETE` → `restore`.
- ⚠ Nunca rode contra o RDS de dev sem imprimir antes o host resolvido.

## Rastreabilidade

| Requisito | Tarefas |
|---|---|
| R1–R3 | T3, T5–T8 |
| R4, R11, R19, R20 | T2 |
| R5–R10, R12, R13 | T5–T8 |
| R14–R17 | T4, T5–T8 |
| R18 | T3 |
| R21, R22 | T5, T8, T9 |

---

## Status (25/09/2026)

| Tarefa | Status | Commit |
|---|---|---|
| T0 | ✅ | `37073371` (`baseline.md`) |
| T1 | ✅ | `6b4ccb2b`, `ae4c56ec` |
| T2 | ✅ | `54112f44` |
| T3 | ✅ | `1beb69f3` |
| T4 | ✅ | `a8f19102` |
| T5–T8 | ✅ | `a8f19102` (escrita) + `54112f44` (rotas e testes) |
| T9 | ✅ | `54112f44` |
| T10 | ✅ | as mesmas 17 falhas da baseline, nenhuma nova (comparação com `comm`) |
| T11 | ✅ `-m pg`: as mesmas 59 falhas da baseline, nenhuma nova; 363 passed (+61) | smoke por `curl` **não** foi feito: `DATABASE_URL` vem só do secret, e subir o servidor contra um banco local exigiria trocá-lo. Os testes `pg` passam pelo app inteiro (lifespan ativo), que é o caminho que o smoke mediria. |

### Desvios do design (SPEC_DEVIATION)

1. **`source_path` anulável em `expert_version`, `method_version` e `dossier_version`.** Era
   `NOT NULL`, e a v3 grava sem arquivo. Entrou na mesma migration (`a7c3e9f1b2d4`), seguindo o
   precedente de `c9f2a7d31b04` em `squad_version`. O downgrade falha, de propósito, se já
   houver versão gravada pela v3.
2. **"Nada mudou" compara o conteúdo, não o `content_hash` gravado.** O hash que o ingestor
   gravou é o do arquivo. Comparar hashes faria o primeiro `PUT` de todo item ingerido criar
   uma versão idêntica. Agora a comparação é entre a ficha vigente e o corpo, os dois
   normalizados pelo mesmo modelo pydantic. O `content_hash` das versões da v3 é o SHA-256
   desse canônico.
3. **Valores de `acao`:** `criar_identidade`, `nova_versao`, `publicar_rascunho` e
   `inalterado`.
4. **Arquivos de teste:** a leitura e o uso são cobertos pelos `test_pg_routes_v3_*.py`, que
   passam pelo app inteiro. Não existem `test_pg_ai_crew_leitura.py` nem
   `test_pg_ai_crew_uso.py` separados. As três mutações de controle (scoping sem o filtro,
   `model` não herdado, fallback fora do uso) foram pegas.
5. **"Em uso" procura referenciadores de qualquer dono**, não só do acervo compartilhado. Um
   squad de cliente que escala um agente da MJV também trava o arquivamento.

### Fora do escopo, mas vale saber

- O `PUT /squad/studio/squads/{slug}` (`writer._ref`) ainda senta agente **arquivado**: a
  resolução dele não olha `archived_at`.
- Esta migration e a `3e7a91c5d2f8` (branch `feat/ai-crew-carga-por-migration`) partem de
  `c9f2a7d31b04`. A que for mergeada depois precisa rebasear o `down_revision`.
