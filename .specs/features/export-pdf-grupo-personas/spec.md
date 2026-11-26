# Export PDF — Grupo de Personas

## Contexto

Atualmente o sistema exporta um PDF individual por persona via `exportPDF()` client-side. O usuário precisa de um PDF consolidado contendo **todas as personas de um grupo**, acessível pelo menu de ações do card do grupo.

**Problema identificado:** O frontend usa `usePersonas()` que retorna dados resumidos (`_resumo_fields`) e filtra por `clusterId` no client-side. Porém `clusterId` no resumo é preenchido com `p.grupo` (campo texto legado), não com `p.grupo_id` (UUID que é a FK para `GrupoPersona.id`). Resultado: filtragem falha → "Nenhuma persona encontrada neste grupo."

**Decisão:** Criar endpoint backend dedicado `GET /grupos/{grupo_id}/personas` que busca personas completas via `Persona.grupo_id`. O frontend chama esse endpoint ao clicar em "Baixar", e gera o PDF client-side com o template HTML existente.

## Escopo: Medium

- ~5 arquivos
- Reutiliza template HTML→print existente no frontend
- Novo endpoint simples no backend (pattern já existe: `obter_persona`)

---

## Requisitos

### R1 — Endpoint `GET /grupos/{grupo_id}/personas` (backend)

| Campo | Valor |
|-------|-------|
| Onde | `apps/api-personas-sinteticas-quali/routes/personas.py` |
| Rota | `GET /grupos/{grupo_id}/personas` |
| Lógica | Busca todas as personas onde `Persona.grupo_id == grupo_id AND Persona.user_id == user_id`, retorna array de perfis completos (via `_perfil_from_dados`) |
| Resposta | `PersonaDetalheResponse[]` — mesmo shape de `GET /personas/{persona_id}` |
| Erro | 404 se grupo não existe; array vazio se grupo existe mas sem personas |

### R2 — Função DB `listar_personas_por_grupo`

| Campo | Valor |
|-------|-------|
| Onde | `apps/api-personas-sinteticas-quali/db.py` |
| Assinatura | `listar_personas_por_grupo(grupo_id: str, user_id: str) -> list[dict]` |
| Lógica | `SELECT * FROM personas WHERE grupo_id = :grupo_id AND user_id = :user_id`, depois `_perfil_from_dados` para cada |

### R3 — Item "Baixar" no menu de ações do grupo (já implementado)

| Campo | Valor |
|-------|-------|
| Onde | `PersonaCard.tsx` — DropdownMenu do card de grupo |
| O quê | `DropdownMenuItem` com ícone `Download` e label "Baixar" |
| Posição | Entre "Editar" e "Apagar" |

### R4 — Handler `onDownload` busca via API (frontend)

| Campo | Valor |
|-------|-------|
| Onde | `SyntheticUsersGrid.tsx` |
| O quê | `handleDownloadCluster` chama `GET /grupos/{grupo_id}/personas`, depois `exportGroupPDF(group, personas)` |
| Loading | Toast "Gerando PDF..." durante o fetch |
| Erro | Toast de erro se fetch falha ou retorna array vazio |

### R5 — Função `exportGroupPDF` (já implementado)

| Campo | Valor |
|-------|-------|
| Onde | `apps/web/src/lib/export-persona.ts` |
| O quê | Gera HTML com header do grupo + cada persona com page-break + footer |

### R6 — Tratamento de dados ausentes

| Campo | Valor |
|-------|-------|
| O quê | Seções omitidas quando campos estão vazios; toast de aviso se grupo vazio |

---

## Fora de escopo

- Geração PDF server-side (mantém client-side via HTML→print)
- Download em formato diferente de PDF

---

## Referências

- Template PDF: `apps/web/src/lib/export-persona.ts`
- Card do grupo: `apps/web/src/features/synthetic-users/components/PersonaCard.tsx`
- API router: `apps/api-personas-sinteticas-quali/routes/personas.py`
- DB layer: `apps/api-personas-sinteticas-quali/db.py` → `_perfil_from_dados`
- Model: `Persona.grupo_id` é a FK para `GrupoPersona.id`
