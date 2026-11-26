# Estúdio — "Criar squad" registra o squad como RASCUNHO

Pedido (07/10/2026): "na página `/canvas/studio/squads` quando o usuário criar squad, o
sistema deve registrar o squad como rascunho."

## Situação atual
- O front (`useCreateSquad` → `criarSquadV3`, commit c3410599) faz `POST /squad/v1/squads`
  antes de abrir o squad (tanto "Montar do zero" quanto a rota `/new`).
- No `api-ai-squad-v4`, essa rota de compat (`compat/v3_router.py:create_squad`) chama
  `SaveEntityUseCase.create`, que grava a v1 como **published** (`insert_published` +
  `published_version_id`). Logo, um squad recém-criado — vazio — nasce publicado.

## Requisitos
- SCR-01 `POST /squad/v1/squads` cria a identidade com a **v1 em `draft`**:
  `published_version_id` nulo, `published_at` nulo. Resposta 201
  `{slug, version: 1, status: "draft", acao: "criar_identidade"}`.
- SCR-02 Mesmas regras de criação de hoje: só `mjv-admin`; acervo compartilhado; slug ativo →
  409 (o front tenta o próximo slug); slug arquivado → 409; referência inexistente → 422;
  nada gravado em erro.
- SCR-03 O rascunho criado aparece na lista (`GET /squad/v1/squads`, `status: "draft"`) e na
  ficha (`GET /squad/v1/squad/{slug}`) — o F5 e o "Continuar" seguem funcionando.
- SCR-04 `PUT /squad/v1/squads/{slug}` sobre esse rascunho o regrava (continua `draft`,
  `acao: "salvar_rascunho"`); publicar continua sendo `POST /api/v1/admin/workflows/{key}/
  versions/{v}/publish`.
- SCR-05 Fora do escopo: `POST /api/v1/admin/squads` (paridade v3 → segue publicando),
  criação de agents/methods/dossiers pelo `/squad/v1`, e o duplicar (só local).

## Desenho (inline)
- `SaveEntity.create(..., draft: bool = False)` — com `draft=True` a v1 é inserida por
  `insert_draft` (mesma trava, 409, referências e anúncio do `_save`).
- `compat/v3_router.py:create_squad` passa `draft=True`.

## Deferido
- Selo "Rascunho" na prateleira `/canvas/studio/squads` (o front hoje não lê `status`).

## Status
✅ Implementado em 07/10/2026 — unit admin 261/261, e2e studio (compat + PUT) 25/25.
