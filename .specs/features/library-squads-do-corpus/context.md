# Squads da biblioteca vindos do corpus — Decisões do usuário

Capturadas em 2026-07-31, antes da spec. Cada decisão fecha uma área cinzenta que mudaria
materialmente o trabalho.

---

## D-0 — Premissa corrigida: "crew_data" = o corpus (duas pastas)

**Pedido original:** _"quando a página `/canvas/library/squad` é carregada deveria carregar
os squads que encontram-se dentro da pasta `crew_data` que está dentro da `api-ai-squad`"_.

> **⚠ ATUALIZADO em 2026-07-31, depois da implementação.** O usuário moveu `data/squads/`
> para **`crew_data/squads/`**, eliminando a pasta irmã: o corpus passou a ser UMA pasta só,
> e `config.SQUADS_DIR` agora deriva de `CREW_SKILL_DIR`. A premissa abaixo descreve o
> layout de quando a decisão foi tomada — e é o que a torna legível. O pedido original
> ("os squads que estão em `crew_data`") virou literalmente verdade.

**Medido na época:** `crew_data/` **não continha squads**. Ele tinha:

| Pasta | Conteúdo |
|---|---|
| `crew_data/library/agents/` | 22 agentes (`.md`) |
| `crew_data/engine/session-recipes/` | 9 receitas (`.md`) |
| `crew_data/library/knowledge/` | 43 métodos + 8 dossiês setoriais |
| `crew_data/library/visual-artifacts/` | 7 readouts (HTML + contexto) |

Os manifestos de squad viviam em **`apps/api-ai-squad/data/squads/*.yaml`** (6 arquivos) —
hoje em `crew_data/squads/`.

As duas pastas são **o mesmo corpus** por construção do serviço:

- `config.CREW_SKILL_DIR` (= `crew_data/`) + `config.SQUADS_DIR` (então `data/squads/`,
  hoje `crew_data/squads/`);
- `config.validar_corpus()` exige as duas;
- `scripts/ingest_crew_data.py` ingere as duas para as tabelas `crew_*`;
- `corpus_source` serve as duas sob a mesma flag `CREW_CORPUS_SOURCE`.

**Decisão:** ler o pedido como _"a aba Squads deve listar os squads do **corpus**"_ — os 6
manifestos. Nenhum outro artefato de `crew_data/` é candidato a "squad" (receita é receita,
agente é agente).

---

## D-1 — A aba lista SÓ os 6 do corpus  ⟳ *revista em 2026-07-31*

**Escolha atual:** só o corpus. Nenhum squad do seed entra na aba — nem os 6 `live`
(substituídos pelo manifesto de mesmo `engineSlug`) nem os 14 `preview`.

**Por quê a revisão:** na UAT o usuário viu 20 cards e reportou "carregando mais squads do
que tem dentro da pasta". A escolha original preservava a vitrine comercial; na tela, ela
misturou 14 times que o motor não executa com os 6 que ele executa, sem que a diferença
fosse legível. A aba passa a mostrar o que é real.

**Escolha original (revogada):** corpus **+** preview, pelo mesmo princípio da spec irmã
`library-perfis-do-crew-data` — o que só existe no seed não é apagado da tela por esta
feature. Fica registrada porque explica por que o código nasceu com o filtro de `preview`.

**Consequência:** os 14 `preview` continuam no banco (`crew.squads`) e seguem alimentando
Canvas, Triagem e Sessões por D-4 — só saíram da biblioteca.

---

## D-2 — Membros resolvem contra os perfis do corpus

**Escolha:** os agentes citados no manifesto (`members[].agent`) são resolvidos contra os
**22 perfis do corpus** (`GET /squad/catalog/profiles`), não contra os 48 experts do seed.

**Por quê:** é o que o motor executa, e é coerente com a aba Perfis, que já lê dali. Medido:
os 22 agentes do corpus cobrem **100%** dos membros dos 6 manifestos — nenhum órfão.

**Consequência:** os 14 squads preview continuam referenciando experts do seed, que não estão
nos perfis do corpus. A pool de experts entregue ao explorer é a **união** das duas coleções
(corpus vence no id repetido) — ver D-2 no `design.md`.

---

## D-3 — O lead é um orquestrador sintético

**Escolha:** o card de lead é montado a partir de `orchestrator.title` do manifesto
("Facilitador", "Coordenador do Comitê").

**Por quê:** o manifesto **não declara um agente lead** — só o título do orquestrador. O
seed resolve isso com um expert `facilitador` fabricado, que é lead dos 6 squads live. Manter
um lead sintético preserva o visual atual (avatar de lead + `leadTitle`) sem tocar em
`SquadCard`/`SquadDetail`, que hoje assumem que existe um lead.

**Rejeitado:** herdar `leadId` da vitrine (some para manifesto sem par na vitrine) e
lead vazio (exigiria mexer nos dois componentes por um ganho nulo).

---

## D-4 — Escopo: só a aba Squads

**Escolha:** Canvas, Triagem e a aba Atividades continuam no catálogo atual
(`GET /squad/catalog/squads`, `GET /squad/catalog/experts`).

**Por quê:** mesmo recorte da spec de Perfis. A Triagem cruza vitrine × corpus no backend
(`triage_catalog.build_catalog`) e o Canvas executa sessão: trocar a fonte lá é uma onda
própria, com UAT própria.

---

## D-5 — O nome exibido vem do manifesto

**Escolha:** título e missão do card saem do manifesto, não da vitrine.

| Vitrine (hoje na tela) | Manifesto (depois) |
|---|---|
| Sprint de conceito | Inovação v3 |
| Ranking de oportunidades | Comitê de Oportunidades |
| Cenários de risco | Comitê de Crise: Risco |
| Cenários do cliente | Comitê de Crise: Comportamento do Consumidor |
| Cenários de ruptura | Comitê de Crise: Pensadores |
| Inteligência estratégica | Squad de Inteligência Estratégica Claro |

**Por quê:** fonte única. É a mesma regra de `catalog_profiles._to_expert_dict`, onde
`perfil.name` do corpus vence e a vitrine só preenche o que o corpus não tem.

**Aceito conscientemente:** os nomes comerciais somem da aba Squads. Eles seguem no banco
(`crew.squads`) e continuam alimentando Canvas/Triagem/Atividades por D-4.
