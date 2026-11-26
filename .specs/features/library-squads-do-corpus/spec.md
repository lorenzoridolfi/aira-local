# Squads da biblioteca vindos do corpus — Specification

**Escopo:** Large
**Apps:** `apps/api-ai-squad` (rota nova) + `apps/web` (consumo na aba Squads)
**Depende de:** `crew-data-corpus-entidades` (tabelas `crew_*` + ingestor),
`crew-corpus-fonte-configuravel` (porta `corpus_source` + `CREW_CORPUS_SOURCE`) e
`library-perfis-do-crew-data` (rota `/squad/catalog/profiles`, que esta feature consome).
As duas primeiras em `develop`; a terceira nesta branch (`feat/squad-library-do-web-mock`).
**Decisões do usuário:** `context.md` (D-0 a D-5)

---

## Problem Statement

A página `/canvas/library/squads` já carrega do backend real — mas da fonte errada, pelo
mesmo motivo que a aba Perfis carregava: ela consome `GET /squad/catalog/squads?status=all`,
que lê `crew.squads`, semeada por `src/catalog_seed.py` — uma tradução fiel do mock antigo
do front (`apps/web/src/mocks/aira-squad-mock-data.ts`).

Os squads que o motor **de fato executa** são os 6 manifestos de `crew_data/squads/*.yaml`,
ingeridos para `crew_squad_manifests` + `crew_squad_manifest_members`. Nenhuma rota os expõe
ao front: `corpus_source.list_squads()` só é consumido internamente pela triagem
(`triage_catalog.build_catalog`) e pela rota-lab `GET /squad/squads`.

O resultado é uma biblioteca que descreve o time por um retrato curado à mão, que já
divergiu do time real — e que continuará divergindo em silêncio a cada edição de manifesto,
porque nada liga as duas fontes.

## Mapa da divergência (medido em 2026-07-31)

| | `crew.squads` (seed do mock) | `crew_data/squads/*.yaml` (corpus) |
|---|---|---|
| Squads | 20 (6 `live` + 14 `preview`) | 6 |
| Casamento | os 6 `live` têm `engine_slug` = slug do manifesto (1:1) | — |
| Nome | comercial ("Sprint de conceito") | do manifesto ("Inovação v3") |
| Membros | superset: + `facilitador` sempre, + `analisador-de-padroes` em 2 | `role → agent` (3 a 5 por time) |
| Lead | expert fabricado `facilitador` nos 6 | não existe — só `orchestrator.title` |
| Receita | ausente do payload | `recipe` (obrigatório) |
| Synthesizer | tratado como membro comum quando aparece | campo próprio, fora de `members` |
| Vitrine (`category`, `keywords`, `knowledgeIds`) | presente | ausente |
| `context` / `posture` / `quality_gate` | ausente | presente |

Nenhum membro dos 6 manifestos está fora dos 22 agentes do corpus — a resolução de membros
contra os perfis (D-2) cobre 100% hoje.

## Goals

- [ ] **G1** — A aba Squads lista os 6 squads do corpus, com nome, missão, receita e membros
      vindos dos manifestos.
- [ ] **G2** — Cada membro é o agente real do corpus, resolvido contra os perfis de
      `/squad/catalog/profiles` (D-2), com as habilidades que o agente tem no corpus.
- [ ] **G3** — O lead de cada card é o orquestrador do manifesto (`orchestrator.title`),
      sintético (D-3).
- [ ] **G4** — A aba lista SÓ os squads do corpus; nenhum squad do seed entra (D-1, revista em 2026-07-31).
- [ ] **G5** — Zero regressão no Canvas, na Triagem e na aba Atividades, que seguem no
      `GET /squad/catalog/squads` intocado (D-4).
- [ ] **G6** — A rota nova respeita `CREW_CORPUS_SOURCE` (banco ou arquivo) sem branch no
      front, e falha alto (503) quando o corpus não está disponível.
- [ ] **G7** — Nenhuma resposta expõe provider/modelo/endpoint de LLM, nem os campos
      internos do manifesto que só servem ao motor.

## Out of Scope

| Item | Motivo |
|---|---|
| Alterar `GET /squad/catalog/squads` | D-4: alimenta Canvas/Triagem/Atividades; mexer ali é outra onda |
| Trocar a fonte no Canvas, na Triagem e em Atividades | D-4 |
| CRUD de squad no corpus | O corpus é read-only por rota; a ingestão é por script. O "Criar squad" da biblioteca segue em memória, como hoje |
| Exibir `context` / `posture` / `quality_gate` na UI | O corpus tem, a UI não tem onde mostrar. Onda de UI própria |
| Exibir o `role` da receita por membro | O tipo `RecipeRole` do front é uma união de 6 valores e os manifestos usam 18 (`panelist`, `advisor`, `sector-specialist`…). Alargar a união é mudança de contrato — ver Riscos |
| Dossiê vinculado ao membro (`members[].dossier`) | `SquadMember` não tem onde carregá-lo; some junto com o `role` |
| Remover os 14 `preview` do BANCO | D-1 revista tirou-os da biblioteca, não do `crew.squads`: Canvas/Triagem/Sessões seguem lendo de lá (D-4) |

---

## Requirements

### R1 — Rota de leitura dos squads do corpus (backend)

| ID | Requisito |
|---|---|
| R1.1 | `GET /squad/catalog/library-squads` devolve os squads do corpus já no shape do front, sem tradução no cliente |
| R1.2 | A leitura passa por `corpus_source` (nunca por `store_corpus`/`corpus_files` direto), respeitando `CREW_CORPUS_SOURCE` |
| R1.3 | O payload é `{ "squads": [...], "orchestrators": [...] }` — os leads sintéticos (D-3) viajam à parte, porque não são agentes do corpus |
| R1.4 | Cada squad carrega: `id` (= slug do manifesto), `name`, `mission`, `recipe`, `engineSlug`, `status: "live"`, `leadId`, `leadTitle`, `members[]` |
| R1.5 | `members[]` sai na ordem do manifesto (`ordinal` no banco, ordem do YAML em arquivo); o `synthesizer`, quando declarado e ausente de `members`, entra ao final |
| R1.6 | `skillIds` de cada membro = os métodos que o agente tem no corpus (mesma fonte de `/catalog/profiles`) |
| R1.7 | Os campos de vitrine que o corpus não tem (`category`, `keywords`, `knowledgeIds`) vêm de `crew.squads` casando `engineSlug`; ausentes quando não há par |
| R1.8 | `name`/`mission` vêm SEMPRE do manifesto (D-5); a vitrine não sobrescreve |
| R1.9 | Corpus indisponível → 503 pelo `routes._guard.guard`, como as demais rotas de catálogo. Nunca degradar em silêncio |
| R1.10 | Vitrine indisponível em `CREW_CORPUS_SOURCE=files` → segue sem os campos de vitrine, com `WARNING` (mesma concessão de `catalog_profiles.list_profiles`) |
| R1.11 | Membro cujo agente não existe no corpus é DESCARTADO com `WARNING` nomeando squad e agente — nunca vira card fantasma |
| R1.12 | A rota é pública (sem auth), como as demais `/squad/catalog/*` |

### R2 — Consumo na aba Squads (front)

| ID | Requisito |
|---|---|
| R2.1 | Hook próprio (`useLibrarySquads`), fora do `SquadCatalogProvider` — o provider monta no Canvas e na Triagem, e o dado é exclusivo da biblioteca |
| R2.2 | O hook passa pelo `useFetch` (dedup por chave), não por `useEffect` cru — é o que impede o double-invoke do StrictMode de virar duas requisições |
| R2.3 | A aba Squads renderiza SOMENTE os squads do corpus (D-1 revista); nenhum squad do seed aparece, `live` ou `preview` |
| R2.4 | O `SquadsExplorer` recebe uma pool de experts que resolve as três origens: perfis do corpus + orquestradores sintéticos + experts do seed (que é o que o form de criação oferece), deduplicada por id com o corpus vencendo |
| R2.5 | A coleção nova é estado SEPARADO de `squads`, que segue alimentando Atividades, o `SquadFormDialog` e o CRUD em memória (D-4) |
| R2.6 | O seed do estado novo acontece uma vez, após carregar, sem sobrescrever o que o CRUD adicionou — mesma disciplina dos dois seeds já existentes no `LibraryView` |
| R2.7 | Enquanto carrega, a aba não pisca lista alguma; sem dados, cai no empty state do explorer em vez de preencher com o seed |
| R2.8 | Erro na rota nova não derruba a página: a aba fica vazia com o empty state, sem crash |

### R3 — Segurança

| ID | Requisito |
|---|---|
| R3.1 | O payload não contém `context`, `posture`, `quality_gate`, `language`, `synthesizer` cru, nem qualquer campo de `crew_agents` ligado a LLM (`model`, `persona`) |
| R3.2 | `tests/test_nao_vaza_llm.py` cobre a rota nova, pelas DUAS entradas (gateway e ALB direto), como manda a regra do projeto |

---

## Success Criteria

| ID | Critério | Como verificar |
|---|---|---|
| SC1 | `GET /squad/catalog/library-squads` devolve 6 squads com 3–6 membros cada | `curl` + contagem contra `crew_data/squads/` |
| SC2 | O mesmo payload sai idêntico nas duas origens da flag | teste de contrato rodando a rota com `CREW_CORPUS_SOURCE=files` e `=db` |
| SC3 | A aba Squads mostra 6 cards — um por manifesto de `crew_data/squads/` | UAT visual em `localhost:5173/canvas/library/squads` |
| SC4 | Os títulos são os do manifesto (tabela de D-5) | UAT visual |
| SC5 | Abrir um squad do corpus na árvore mostra os membros com as habilidades do corpus | UAT visual |
| SC6 | Canvas, Triagem e Atividades inalterados | UAT: criar sessão pela triagem e abrir Atividades |
| SC7 | Suíte `api-ai-squad` com o mesmo conjunto de IDs das 22 falhas ambientais pré-existentes | `diff` contra `baseline.txt` |
| SC8 | Suíte `web` verde, incluindo os testes novos | `pnpm test` |

---

## Riscos

| Risco | Impacto | Mitigação |
|---|---|---|
| `RecipeRole` do front não cobre os 18 papéis dos manifestos | Alargar a união é mudança de contrato que respinga em Perfis e no Canvas | Out of scope: o `role` do manifesto não é exibido nesta onda |
| Ids do corpus (`innovation-crew-v3`) colidirem com ids do seed (`squad-innovation-v3`) na lista concatenada | Seleção abriria o registro errado | Não colidem (medido); teste de guarda contra a concatenação |
| Membros do `preview` sumirem ao trocar a pool de experts | 14 cards vazios, em silêncio | R2.4: pool é a UNIÃO, com teste que conta os membros renderizados de um `preview` |
| N+1 no modo banco (1 `list_squads` + 6 `load_squad`) | 7 round-trips por request | Aceito e documentado: 6 manifestos, rota de biblioteca, sem loop de UI. Medir antes de otimizar |
| `apps/web` não tem `strictNullChecks` | O `tsc` não aponta o campo opcional esquecido | Verificação por TESTE, nunca por tipo — vale para toda task do front |
