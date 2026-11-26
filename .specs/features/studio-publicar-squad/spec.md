# Publicar e despublicar squad no banco

**Data:** 2026-10-07 · **Escopo:** Medium (api-ai-squad-v4 compat + apps/web, Squad Studio)

## Problema

Em `/canvas/studio/squads/{slug}/workflow`, o "Publicar squad" do diálogo (`PublishDialog`)
só despacha `squad/publish` na loja da aba: o squad vira "Ativa" na tela e continua `draft`
no banco. O v4 já tem a publicação (`PublishWorkflowVersionUseCase`, INV-11), mas só em
`POST /api/v1/admin/workflows/{key}/versions/{v}/publish` — o gateway repassa só `/squad/*`,
então o front não alcança essa rota.

## Requisitos

| ID | Requisito |
|----|-----------|
| PUB-01 | O v4 expõe `POST /squad/studio/squads/{slug}/publish` (compat, fora do OpenAPI, só `mjv-admin`, biblioteca do `x-customer-id`). Publica o rascunho MAIS RECENTE do squad pelo use case existente e responde `{slug, version, status: "published"}`. |
| PUB-02 | Sem rascunho (tudo já publicado) → 409 `invalid_transition`. Squad inexistente → 404. Bloqueios INV-11 (sem fases, item referenciado inativo/não publicado) → 422 com `problems`. |
| PUB-03 | Ao confirmar "Publicar squad", o front SHALL chamar `POST /squad/studio/squads/{slug}/publish` (via `apiFetch`, com token). Só depois do 2xx a loja marca o squad como publicado e o toast de sucesso aparece. |
| PUB-04 | Falha → toast de erro com a frase do status (409: já publicado/sem rascunho; 422: o que bloqueia; 404; 401/403; 503) e o squad continua `draft` na tela. O diálogo fica aberto. |
| PUB-05 | Enquanto a requisição corre, o botão "Publicar squad" fica desabilitado (sem duplo clique). |
| PUB-06 | Squad que só existe nesta aba (nunca foi ao banco) não chama o endpoint: toast de erro dizendo que é preciso gravá-lo antes (`Sugerir squad`). |

### Despublicar (07/10, mesma tarde)

| ID | Requisito |
|----|-----------|
| DES-01 | O v4 expõe `POST /squad/studio/squads/{slug}/unpublish` (compat) e `POST /api/v1/admin/workflows/{key}/unpublish`. O squad fica sem versão ativa (`published_version_id = NULL`), o que faz o motor parar de rodá-lo; runs já iniciados seguem, porque carregam a versão pelo id. Sem versão ativa → 409; inexistente → 404. |
| DES-02 | Versão publicada é imutável (trigger INV-10 no banco), então nunca volta a `draft`. Sem rascunho, nasce a versão N+1 em rascunho, cópia da mais recente; se já houver rascunho, ele segue (índice `uq_squad_version_um_rascunho`). A resposta é esse rascunho: `{slug, version, status: "draft"}`. |
| DES-03 | Com o squad "Ativa" (e no banco), o botão do header é **Despublicar**, no lugar de Publicar. Ele pede confirmação e chama o endpoint; só depois do 2xx a tela volta a "Rascunho" e o botão volta a ser Publicar. A validação do rascunho não barra o despublicar. |
| DES-04 | Falha → toast "Squad não despublicado" com o motivo (409: já não está publicado), e o squad continua "Ativa". Cancelar a confirmação não chama o banco. |

## Fora de escopo

- Gravar no banco as edições feitas no painel antes de publicar (`draft.save()` é local; o
  `Continuar`/`Sugerir` é quem faz o PUT). Publicar publica o rascunho que está no banco.
- Ativar/voltar versão (`/activate`).
- Publicar edições de um squad ativo sem despublicar: com o squad "Ativa" o header só
  oferece Despublicar. Para publicar uma revisão nova, é preciso despublicar e publicar de novo.
