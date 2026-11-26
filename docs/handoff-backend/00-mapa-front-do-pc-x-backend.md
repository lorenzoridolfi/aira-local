# 00. Mapa: o que o front chama e onde está a instrução

Revisto em 03/11/2026 para a branch em que o backend volta ao estado da develop
(`de2b3f1cc`) e o front é o da Flint. O que o backend da develop já serve está marcado ✅/🟡;
o que precisa ser construído aponta para a nota que o especifica. Para a ordem de construção
e de deploy, comece pela nota 42.

Onde estão as notas: 01 a 29 na `flint-squads` do `aira-squad-mock`; 30 a 35 na
`ai-squad-admin` do PC; 37 a 46 e este mapa aqui.

Legenda: ✅ a develop serve · 🟡 serve com outro prefixo ou contrato · 🔨 a construir, com spec · ❌ falta, sem spec.

## Motor de squads (`/squad/*`, serviço `api-ai-squad`, v4)

A sala na janela, a aba Cliente e a pergunta do gate já estão na develop.

| O front chama | Estado | Instrução |
|---|---|---|
| `/squad/v3/{squads,agents,methods}`, `…/archived`, `…/restore`, `…/purge` | 🟡 o v4 serve em `/squad/v1/*` | 35 §1-2, 30 |
| `/squad/v3/participants` | 🟡 `/squad/v1/participants` | 35 §1 |
| `/squad/studio/{methods,dossiers}` | 🟡 `/squad/v1/{methods,dossiers}` | 35 §1, 15 |
| `/squad/studio/squads/{slug}` | ✅ | 35 §1 |
| `/squad/studio/propose` (compor, completar, completo) | 🔨 a develop só tem a sugestão de elenco (`/squad/studio/squads/{slug}/suggest-experts`) | **44**, 10 |
| `GET /squad/v1/processes` (fichas dos squads publicados) | 🔨 | **44** |
| `/squad/catalog/{squads,experts,profiles,suggestion}` | 🟡 `/squad/v1/catalog/{squads,agents,profiles,suggestion}` | 35 §1, 08, 22 |
| `/squad/catalog/audience`, `…/squads/{slug}/audience` | ✅ | 08, 09, 14 |
| `/squad/catalog/library-squads`, `/squad/capabilities/*` | ❌ (o front da develop não usa) | 03, 04, 08 |
| `/squad/catalog/triage-script`, `/squad/triage/suggest` | 🟡 `/squad/v1/session/triage` e `/squad/v1/session/suggestions` (`compat_triage_router.py:32-33`) | 08, 35 §1 |
| `/squad/v2/sessions`, `/squad/sessions/*` (criar, retomar, chat, stream) | 🟡 `/squad/v1/session/*`, sem `mode` e com `attachment_ids` | 35 §1 e §8, 01, 02, 11, 23 |
| A pergunta do gate (`question` no frame `gate` e no `paused_gate`) | ✅ desde 26/10 (`a3e32274d` do PC): a resposta vai pelo `/approve`, com os rótulos marcados no `adjustment` | 23 |
| `/squad/v2/sessions/{id}/resume` e `PATCH …/mode` (a pausa do PC) | ❌ de propósito: o v4 pausa pela fase e retoma pelo `/approve` | 23, 35 §1 |
| O entregável do squad (`entregavel` no `PUT` do Studio, `meta.forma`) | 🔨 `deliverable_layout` com `nome` e guardas no `PUT`, síntese pelas abas, `meta.forma` | 38, **39**, **40** |
| Catálogo de componentes e `gera` dos métodos | 🔨 `GET /squad/v1/componentes` e `generates` em `/squad/v1/methods` | **40** §3 |
| Biblioteca de templates do Studio | 🟡 `GET /squad/v1/templates` existe; fica vazia até o corpus entrar no banco | **40** |
| `/squad/studio/squads/{slug}/{publish,unpublish}` | ✅; o Salvar squad e o Salvar rascunho do header os usam com o `PUT` da ficha | **42** §5 |
| A trava da sessão (`/lock`, `lock` na lista e no detalhe) | 🔨 `/squad/v1/session/{id}/lock` | **41** |
| O roteiro de chat (propor, gravar, ensaiar) | 🔨 `/squad/studio/squads/{slug}/{propose,rehearse}-chat-script`; grava pela ficha (`chat_script`) | **41** |
| O chat da sessão: destino, contexto novo, ajuste no gate, refazer, versões, SSE | 🔨 `POST`/`GET …/chat` estendidos, `…/chat/confirm`, `…/versions` | **43** |
| Texto de PDF e Office no dossiê | 🔨 `POST /squad/v1/rag/extract-text` | **44** |
| `/squad/v2/knowledge/{dossie}/{arquivo}` | 🟡 `/squad/v1/knowledge/{dossie}/{arquivo}` (`compat_session_run_router.py:63`) | 35 §1, 03 |
| `/squad/clients/{t}/layer` (`GET`, diretrizes, docs) | 🟡 sem `?agent=`; com a 44, `?agent=` passa a 422 | 35 §4, 24, **44** |
| `/squad/clients/{t}/layer/{resumo,preview}` | 🔨 | **44**, 35 §4, 24 |
| `/squad/clients/{t}/layer/acervo` e `…/acervo/{dossie}/{arquivo}` | 🔨 | **44**, 35 §5, 25 |
| `/squad/clients/{t}/layer/{dossies,complemento}` | ❌ | 35 §5, 25 |
| `/squad/clients/{t}/layer/busca-web` e a busca da fase | ❌ | 35 §7, 28 |
| `/squad/clients/{t}/squads/{s}/comportamentos`, `/squad/comportamentos/copiar` | ❌ | 35 §6, 27 |
| `/squad/clients/{t}/anexos` | ❌ (a tela saiu no PC) | 35 §8, 29, 34 |
| Cópia do squad do cliente | ❌ | 35 §3, 31 |

⚠ Antes de ligar o front do PC ao v4: o `PUT …/layer/diretrizes?agent=x` sobrescreve as
diretrizes do cliente, e o `dossie` dos documentos é descartado sem aviso (35 §1, achado 4).

## Espaços e documentos (`/app/*`, serviço `api-app`)

| O front chama | Estado | Instrução |
|---|---|---|
| `/app/workspaces/*`, chat, documentos, retry | ✅ | 07 |
| Upload de PPT, DOC, XLS, TIFF e texto; Office sem Textract; razão da falha (`metadata.indexError`) | 🔨 | **46** |
| Prévia do documento (`…/documents/:id/text`, `…/pages`) | 🔨 sem tela no front ainda | **46** |
| `/app/admin/*`, `/app/invitations/*`, `/app/leads` | ✅ | 06 (ferramentas e flags), 07 |

## Personas sintéticas e Quali (`/personas/*`, serviço `api-personas-sinteticas-quali`)

| O front chama | Estado | Instrução |
|---|---|---|
| grupos, personas, entrevistas, pesquisas, orquestração, tickets de stream | ✅ | 13, 16, 17 |
| `/personas/questionarios` (biblioteca com nome) | ❌ tirada de propósito na develop | **37**: adaptar o front, não recriar |

## O que ainda não foi olhado

- Rotas montadas em tempo de execução que a busca por texto não pega (`${base}/…` em
  `lib/use-client-layer.ts`). As que importam já estão nas notas 24, 25 e 28; refazer a
  conferência se surgir chamada nova.
