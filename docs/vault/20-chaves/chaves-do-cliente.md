---
tipo: chaves
tags: [chaves, cliente, contexto, audiencia, v4]
aliases: [Chaves do cliente, Campos do cliente, Campos da camada do cliente, Campos da audiência]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/migrations/versions/20261015_v4_0004_squad_audience.py
  - apps/api-ai-squad/migrations/versions/20261022_v4_0014_client_layer.py
  - apps/api-ai-squad/app/modules/admin/domain/client_layer.py
  - apps/api-ai-squad/app/modules/admin/domain/audience.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/client_layer_router.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/audience_router.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/web/page_fetcher.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/client_layer.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/workflow_projection.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/triage_candidates.py
  - apps/web/src/features/aira-squad/studio/client/ClientContextView.tsx
  - apps/web/src/features/aira-squad/studio/client/ClientDossiesView.tsx
  - apps/web/src/features/aira-squad/studio/client/recursos-da-camada.ts
  - apps/web/src/features/aira-squad/components/AudienceBadge.tsx
  - apps/web/src/lib/audience.ts
  - docs/handoff-backend/44-compositor-ficha-e-cliente-no-v4.md (§3.3, R21 a R27)
---
# Chaves do cliente

O que a MJV guarda **por cliente** para os squads: quem vê cada squad ([[audiencia]]) e o material que entra nas sessões dele ([[camada-do-cliente]]). Tudo se edita no [[squad-studio]] (papel mjv-admin): a audiência pelo selo **Associar a clientes** na ficha ou no card do squad; diretrizes e documentos na **aba do cliente** (seções **Diretrizes** e **Dossiês**). O cliente não edita nada disso.

Legenda: ✅ funciona · 🟡 parcial · 💤 existe e ninguém usa · 🎯 alvo, ainda não existe · 🪦 saiu.

## Audiência (no squad)

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| **Todos os clientes** (selo **Geral**) | `squad.all_clients` | catálogo, `start_run`, Studio | ✅ | Todo cliente vê e roda. Default `false`. Não entra na sugestão da triagem |
| clientes marcados em **Associar a clientes** (selo "N clientes") | `squad_tenant(squad_id, tenant_id)` | catálogo, `start_run`, triagem, Studio | ✅ | Os clientes que veem e rodam o squad. Sem linha e sem Geral = **Interno** |
| **Desassociar squad** (aba do cliente) | remove a linha de `squad_tenant` | Studio | ✅ | Tira o cliente da audiência |
| (sem campo na tela) | `squad.personalizar` | motor | 🟡 | Liga a camada do cliente nas sessões do squad. Default `false`; só a API muda (`PUT …/personalizar`) |

## Camada do cliente (diretrizes e documentos)

Uma linha de `ai_crew.client_layer_doc` por diretriz ou documento. `squad_slug` vazio é a camada do cliente; preenchido é a camada do squad para o cliente.

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (cliente da aba) | `client_layer_doc.tenant_id` | motor, Studio | ✅ | Dono da camada. Até 200 caracteres |
| (squad da camada) | `client_layer_doc.squad_slug` | motor | 🟡 | `NULL` = vale em todos os squads do cliente. A camada por squad só se grava pela API (`?squad=`) |
| **Tom e regras** (seção Diretrizes) | `client_layer_doc` com `kind='diretrizes'`, `corpo_md` | motor, prévia | ✅ | Como agir com o cliente. Uma por camada; até 20.000 caracteres; salvar vazio apaga |
| documento: nome | `client_layer_doc.nome` (`kind='documento'`) | motor, Studio | ✅ | Título do documento no bloco. Obrigatório, até 200 |
| documento: descrição | `client_layer_doc.descricao` | motor, Studio | ✅ | Linha em itálico sob o título no bloco. Até 2.000; default `''` |
| documento: texto | `client_layer_doc.corpo_md` | motor, prévia | ✅ | Vai inteiro no bloco. Até 100.000 caracteres; vazio é recusado |
| documento: origem | `client_layer_doc.origem` (`texto`, `link`, `arquivo`) | Studio | ✅ | Como o texto chegou. Só `link` pode ser recapturado |
| documento: fonte | `client_layer_doc.fonte` (`{localizador, tipo, capturado_em}`) | Studio | ✅ | URL capturada ou nome do arquivo. Obrigatória quando a origem é link |
| (atualizado em) | `client_layer_doc.updated_at`, `updated_by` | Studio | ✅ | Auditoria simples |
| **Como o agente vê** | (derivado) | Studio | 🎯 | O bloco exato que o motor monta, pela rota `preview`. A tela existe; a rota é 🎯 (`docs/handoff-backend/44` R27) |

## Recursos da tela sem lugar no banco da v4

Desligados em `recursos-da-camada.ts`.

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| pastas de dossiê do cliente (**Criar dossiê**, **Renomear**, **Mover para…**) | nenhum | nenhum | 🎯 | Agrupar documentos do cliente. Hoje é um card só, **Documentos de {cliente}** |
| **Complemento** de um documento do acervo | nenhum | nenhum | 🎯 | Texto do cliente somado a um documento da MJV |
| sites de pesquisa do cliente | nenhum | nenhum | 🎯 | Política de busca na web dos squads novos dele |
| tarefa e busca do cliente por célula (fase × agente) | nenhum | nenhum | 🎯 | O que muda só numa fase para esse cliente |
| camada por agente (`?agent=`) | nenhum | nenhum | 🎯 | Hoje o `?agent=` é ignorado; a recusa com 422 é 🎯 (`docs/handoff-backend/44` R21) |

## Tetos do motor e da captura

| Valor | Onde | Estado | Para que serve |
|---|---|---|---|
| 24.000 caracteres | `DEFAULT_MAX_CHARS` em `engine/client_layer.py` (sem variável de ambiente) | ✅ | teto do bloco "Referência do cliente" por sessão |
| 10 s, 2 MB, até 5 redirecionamentos | `page_fetcher.py` | ✅ | captura de link; só endereço público |
| 100.000 caracteres | `MAX_DOCUMENT_CHARS` | ✅ | página capturada maior é cortada, não recusada |

> [!example]- Para devs e agentes de IA
> - Validação e mensagens (em português, mostradas como estão pelo Studio): `admin/domain/client_layer.py` (`clean_guidelines`, `clean_name`, `clean_description`, `clean_document_body`, `clip_captured_text`, `LayerKey.of`).
> - Índices: `ix_client_layer_doc_tenant_squad (tenant_id, squad_slug)`; único parcial `uq_client_layer_doc_diretrizes (tenant_id, COALESCE(squad_slug, '')) WHERE kind = 'diretrizes'`. Check `origem <> 'link' OR fonte IS NOT NULL`.
> - Audiência no SQL: `squad_visible_to` (catálogo, `start_run`) e `squad_associated_to` (triagem) em `workflow_projection.py`; `unscoped` (MJV sem cliente) vê tudo.
> - Rotas: `/squad/clients/{tenant}/layer*` (camada; a leitura `resumo|preview|acervo` é 🎯, `docs/handoff-backend/44` §3.3) e `/squad/catalog/*` (audiência e personalizar).
> - Sem AD própria em `decisions.md` para a camada; a audiência é a spec `api-ai-squad-v4-squad-audience` (AUD-*, D-1 a D-10 da spec).
