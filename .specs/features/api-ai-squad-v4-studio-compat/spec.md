# api-ai-squad-v4 — rotas do Estúdio (`/canvas/studio/squads`) no contrato do api-ai-squad

## Contexto
O `pnpm dev` sobe o v4 na 5803 no lugar do `api-ai-squad`. O gateway repassa `/squad/*` para a
5803 **sem reescrever o prefixo**, e o front do Estúdio chama `/squad/v3/*` e `/squad/studio/*`.
O v4 só expõe `/api/v1/admin/*` (mesmo CRUD da v3, outro caminho e outro formato) → toda
requisição do Estúdio dá 404.

Decisão: o v4 ganha uma **camada de compatibilidade só de interface HTTP** no módulo `admin`
(`interfaces/http/compat/`), que fala o contrato do api-ai-squad e chama os casos de uso do
admin. Front e gateway não mudam. Rotas sem equivalente funcional no v4 ficam de fora e são
listadas abaixo.

## Requisitos (o que o v4 passa a atender)

Contrato comum de todas as rotas COMPAT:
- Auth: `require_mjv_admin` (o Estúdio já é só mjv-admin — StudioGuard). Local: principal fixo.
- Respostas no formato da v3 (sem envelope de página; `acao` em PT:
  created→criar_identidade, new_version→nova_versao, draft_saved→salvar_rascunho,
  unchanged→inalterado).
- 409 "em uso": `{detail, referenciado_por:[{entidade, slug, name}]}` (entidade com nome da v3:
  agent→expert); nas rotas de dossiê do studio, `{detail, bloqueadores:[{tipo, slug, name}]}`.
- Demais erros seguem o problem+json do v4 (`detail` string — o front lê `detail`).

| ID | Rota | Equivale a |
|---|---|---|
| COMPAT-01 | GET `/squad/v3/{squads,agents,methods,dossiers}` → lista nua (todas as páginas) | admin list |
| COMPAT-02 | GET `/squad/v3/{E}/{slug}` → ficha | admin sheet |
| COMPAT-03 | POST `/squad/v3/{E}` → 201 `{slug,version,status,acao}` | admin create |
| COMPAT-04 | PUT `/squad/v3/{E}/{slug}` → `{slug,version,status,acao}` | admin update |
| COMPAT-05 | DELETE `/squad/v3/{E}/{slug}` → 204 / 409 `referenciado_por` | admin archive |
| COMPAT-06 | POST `/squad/v3/{E}/{slug}/restore` → ficha | admin restore |
| COMPAT-07 | GET `/squad/studio/methods` → `{methods:[…, shared]}` (sem body) | list + sheets |
| COMPAT-08 | GET `/squad/studio/methods/{slug}` → campos + `body` | sheet |
| COMPAT-09 | POST `/squad/studio/methods` → 201, sempre no acervo compartilhado | create |
| COMPAT-10 | GET `/squad/studio/methods/{slug}/usage` → `{referenciado_por}` | **novo caso de uso `GetUsage`** sobre `UsageQuery.who_uses` |
| COMPAT-11 | DELETE `/squad/studio/methods/{slug}` → 204 / 409 | archive |
| COMPAT-12 | GET `/squad/studio/dossiers` → `{dossiers:[{slug,name,description,sources,origin,updatedAt,slices:[{filename,slice,ordinal,sources,size,updatedAt}]}]}` | list + sheets |
| COMPAT-13 | GET `/squad/studio/dossiers/{slug}/slices/{filename}` → `{dossier,filename,slice,body}` | sheet |
| COMPAT-14 | POST `/squad/studio/dossiers` `{slug,name,description?,sources?,indexBody?}` → 201 | create |
| COMPAT-15 | PUT `/squad/studio/dossiers/{slug}` `{name,description?,sources?,indexBody?}` | sheet + update |
| COMPAT-16 | DELETE `/squad/studio/dossiers/{slug}` → 204 / 409 `bloqueadores` | archive |
| COMPAT-17 | POST `/squad/studio/dossiers/{slug}/restore` → `{slug}` | restore |
| COMPAT-18 | PUT `/squad/studio/dossiers/{slug}/slices/{filename}` `{slice,body,sources?}` → 201 criado / 200 atualizado | sheet + update (fatia nova ou editada) |

Escopo de acervo: `/squad/v3/*` e escritas de `/squad/studio/*` usam o acervo compartilhado
(a v3 também ignorava `x-customer-id`). As leituras de `/squad/studio/methods*` com
`x-customer-id` somam o acervo do cliente (`shared:false`).

## Fora do escopo — sem equivalente no v4 (reportar)
- GET `/squad/catalog/audience`, PUT `/squad/catalog/squads/{slug}/audience`,
  PUT `/squad/catalog/squads/{slug}/personalizar`, `/squad/clients/{t}/layer*` (6 rotas):
  não existem **nem no api-ai-squad** (só o front as chama).
- GET `/squad/v3/participants`: view `v_participants` (agentes + personas); v4 não lê personas.
- PUT `/squad/studio/squads/{slug}`: squad do painel por TENANT, sem mjv-admin, payload próprio.
- POST `/squad/studio/squads/{slug}/suggest-experts`: composição por LLM.
- DELETE `/squad/studio/dossiers/{slug}/slices/{filename}` e POST `…/move`: o v4 proíbe
  omitir fatia num PUT de dossiê (regra de domínio) — exige caso de uso novo.

## Aceite
- e2e no padrão de `tests/e2e/admin/` cobrindo COMPAT-01..18 (formato, `acao`, 409s).
- Gate do v4: ruff, `mypy --strict app tests/fakes scripts`, lint-imports, testes novos verdes.
- Rodando o v4 na 5803, as requisições da tela carregam (200) para as rotas COMPAT.
