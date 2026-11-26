# Tasks — Script de exportação de personas por grupo (Markdown)

Arquivo-alvo: `apps/api-personas-sinteticas-quali/scripts/exportar_personas_grupo.py` (novo).
Sem dependências novas (sqlalchemy/json/argparse/logging já no projeto).

> **STATUS (2026-06-26): IMPLEMENTADO.** Script + teste criados; `pytest tests/test_exportar_personas_grupo.py`
> verde (12/12). Gate efetivo = pytest (ruff não está instalado no projeto). T0–T6 concluídas e
> consolidadas num único arquivo coeso (renderizadores puros + acesso fino ao banco).
> Pendente: confirmação do usuário para commit + smoke contra banco real (requer VPN/Postgres).

---

## T0 — [investigação] Confirmar mapper do modal e shape de `dados`  ⚠️ bloqueia T2/T3

**What**: Localizar o mapper que o endpoint `GET /personas/{id}` usa para produzir `PersonaDetalheResponse`
(procurar em `db.py`/`routes/` por `_perfil_from_dados` ou equivalente). Verificar contra 1 linha real
de `personas.dados` se o shape é **A (flat)** ou **B (`dados.personas[]`)**.
**Where**: `db.py`, `routes/`, `schemas_personas.py`; uma persona real do banco (ou `metodologia_testes/resultados/.../*.json`).
**Depends on**: —
**Reuses**: mapper existente do endpoint.
**Done when**: documentado (1) nome/local do mapper e se é reutilizável fora do HTTP; (2) shape A vs B; (3) escala OCEAN tratada pelo mapper.
**Tests**: n/a (spike). **Gate**: anotações registradas no topo do script ou em comentário.
**Reqs**: SPGM-03, SPGM-07

## T1 — Esqueleto do script (CLI + conexão + carga)  [P após T0]

**What**: Shebang, `sys.path.insert`, imports, `argparse(--grupo-id, --output)`, `logging.basicConfig`,
`get_session()`, `carregar_grupo`, `carregar_personas`, exit codes; `main()`/`if __name__`.
**Where**: `scripts/exportar_personas_grupo.py`.
**Depends on**: —
**Reuses**: `scripts/seed_user.py` (padrão), `database.get_session`, `models.GrupoPersona/Persona`.
**Done when**: rodar com `--grupo-id` inexistente sai com código ≠ 0 e mensagem clara; existente carrega grupo+personas (log de contagem).
**Tests**: smoke manual contra banco (ou um teste pytest com session/dados fake se viável).
**Gate**: `ruff check scripts/exportar_personas_grupo.py` limpo.
**Reqs**: SPGM-01, SPGM-04, SPGM-05, SPGM-06

## T2 — Helpers Markdown + seções 1-14 do modal

**What**: Helpers (`campo`, `lista`, `secao`, `barra_ocean`, `tabela_timeline`) que omitem vazio;
`extrair_perfil_modal(dados)` (reusa/replica mapper de T0); `render_persona_md` seções 0-11.
**Where**: mesmo arquivo.
**Depends on**: T0, T1
**Reuses**: mapper do endpoint (T0).
**Done when**: persona real renderiza as 14 seções na ordem/labels do modal; campos vazios omitidos; OCEAN em %.
**Tests**: pytest com `dados` de exemplo (`metodologia_testes/resultados/...`) conferindo presença das seções e labels.
**Gate**: pytest verde + ruff limpo.
**Reqs**: SPGM-02, SPGM-03, SPGM-10

## T3 — Seções extras + "Outros dados" (cobertura total)

**What**: Seções 12-22 (âncoras, hierarquia de mídia, mapa de ignorância, personalidade/visão/conhecimento
detalhados, resumo completo, perfil de voz, JTBD, metadados); controle de `chaves_consumidas`;
seção final "Outros dados" com o restante de `dados` + `calibracao`.
**Where**: mesmo arquivo.
**Depends on**: T2
**Reuses**: helpers de T2.
**Done when**: toda chave de um `dados` de exemplo aparece em alguma seção; injeção de chave desconhecida cai em "Outros dados".
**Tests**: pytest — asserts de que chaves extras conhecidas aparecem + chave fake vai para "Outros dados".
**Gate**: pytest verde + ruff limpo.
**Reqs**: SPGM-07, SPGM-08, SPGM-09

## T4 — Cabeçalho do grupo (briefing + attributes)

**What**: `render_grupo_md(grupo)`: campos da tabela + `briefing` (metadata/demografia/atributos/B2B) + `attributes`.
**Where**: mesmo arquivo.
**Depends on**: T2 (helpers)
**Reuses**: helpers.
**Done when**: documento inicia com `# Grupo: {label}` e blocos de briefing/attributes quando existirem.
**Tests**: pytest com grupo de exemplo.
**Gate**: pytest verde + ruff limpo.
**Reqs**: SPGM-11, SPGM-12, SPGM-13

## T5 — Robustez (edge cases) + saída final

**What**: `dados` inválido/None/legado sem quebrar (warning + colunas + "Outros dados"); shape B (casar por id);
falha de conexão → mensagem clara; escrita stdout vs `--output`; grupo vazio.
**Where**: mesmo arquivo.
**Depends on**: T1, T3, T4
**Reuses**: —
**Done when**: todos os edge cases da spec não quebram o script; `--output` grava arquivo; sem `--output` imprime stdout.
**Tests**: pytest cobrindo `dados=None`, JSON inválido, lista `personas[]` múltipla, grupo sem personas.
**Gate**: pytest verde + ruff limpo.
**Reqs**: SPGM-14, SPGM-04, SPGM-06

## T6 — Doc de uso

**What**: bloco docstring no topo + nota no `README.md` (ou `scripts/`) com exemplos de uso.
**Where**: script + README.
**Depends on**: T1-T5
**Done when**: `--help` claro; exemplo `python scripts/exportar_personas_grupo.py --grupo-id <uuid> --output saida.md`.
**Reqs**: SPGM-01

---

## Rastreabilidade (reqs → tasks)

| Req | Tasks |
| --- | ----- |
| SPGM-01 | T1, T6 |
| SPGM-02 | T1, T2 |
| SPGM-03 | T0, T2 |
| SPGM-04 | T1, T5 |
| SPGM-05 | T1 |
| SPGM-06 | T1, T5 |
| SPGM-07 | T0, T3 |
| SPGM-08 | T3 |
| SPGM-09 | T3 |
| SPGM-10 | T2 |
| SPGM-11/12/13 | T4 |
| SPGM-14 | T5 |

**Coverage:** 14/14 reqs mapeados ✅

## Ordem de execução

T0 → T1 → T2 → (T3 ‖ T4) → T5 → T6
</content>
