# Spec: Corrigir dados exibidos nos cards de /personas

## Contexto

A tela `/personas` (`apps/web`) exibe cards (`PersonaCard` / `PersonaListItem`) para cada grupo de personas. Esses cards devem mostrar: **nome do grupo**, **tag** (cliente/projeto), **quantidade de personas no grupo** e **ícones de avatar** representando personas reais do grupo.

Atualmente, os dados exibidos nos cards estão incorretos porque:
1. A lógica de exibição ainda usa funções de mock/placeholder em vez dos dados reais da API.
2. O backend não retorna todos os campos necessários para popular os cards corretamente.

---

## Problema detalhado

### P1 — Tag/Badge hardcoded

**Onde:** `persona-card-helpers.tsx:getClientName()`  
**Problema:** A função faz string matching no `id+label` do grupo procurando "vibra" e retorna um label fixo ("Vibra" ou "Mundo Livre"). Não usa o campo `tags` do tipo `PersonaGroup`.  
**Impacto:** Todos os cards mostram uma tag incorreta que não representa o dado real.

### P2 — Contagem de personas usa hash do ID em vez do dado real

**Onde:** `persona-card-helpers.tsx:getSampleCount()`  
**Problema:** A função gera um número pseudo-aleatório a partir de um hash do `cluster.id`, ignorando completamente os campos `sample_count` e `persona_ids.length` retornados pela API.  
**Impacto:** O número exibido no card não corresponde à quantidade real de personas no grupo.

### P3 — Avatares não usam personas reais do grupo

**Onde:** `persona-card-helpers.tsx:AvatarGroup` chamado em `PersonaCard.tsx:95`  
**Problema:** `PersonaCard` passa apenas `id` para `AvatarGroup`, sem o prop `personas`. Isso faz o componente cair no fallback de avatares genéricos (seeds estáticos). Os avatares nunca refletem personas reais.  
**Impacto:** Ícones de perfil são genéricos e iguais entre cards.

### P4 — Backend não retorna `tags` nem dados suficientes para avatares

**Onde:** `db.py:listar_grupos()` (linhas 350-379)  
**Problema:** O endpoint `GET /personas/grupos` agrupa personas pelo campo texto `grupo` e retorna:
```json
{
  "id": "<nome-do-grupo>",
  "label": "<nome-do-grupo>",
  "description": "",
  "persona_ids": ["uuid1", "uuid2", ...],
  "sample_count": 4,
  "generated_at": "2026-..."
}
```
- `tags` não existe no modelo do banco — nunca é retornado.
- `description` é sempre string vazia.
- Não há dados de personas individuais (nome, sexo, idade) para construir avatares sem uma segunda chamada.

---

## Requisitos

### REQ-01: Exibir contagem real de personas no card

O card deve exibir o número real de personas do grupo, usando `sample_count` ou `persona_ids.length` do payload da API em vez do hash.

**Critério de aceite:**  
- O número no card corresponde à quantidade de personas retornada pelo backend para aquele grupo.

### REQ-02: Exibir tag real (ou remover se não disponível)

Definir uma estratégia para a tag/badge exibida no card:

**Opção A (recomendada):** Não exibir badge quando `tags` é undefined/vazio (o backend não persiste essa informação hoje).  
**Opção B:** Adicionar campo `tags` na tabela `personas` do banco ou como metadado do grupo, retorná-lo na API, e exibi-lo no frontend.

**Critério de aceite:**  
- A badge NÃO exibe valor fictício hardcoded.
- Se implementada Opção B: a badge reflete o valor real cadastrado.

### REQ-03: Avatares devem representar personas reais do grupo

Os ícones de avatar nos cards devem ser gerados a partir de dados reais das personas do grupo (nome, sexo, idade).

**Opção A (recomendada — frontend-only):** O `SyntheticUsersGrid` já carrega todas as personas via `usePersonas()`. Passar a lista `allPersonas` (ou o subset filtrado) para cada `PersonaCard`, que repassa para `AvatarGroup`.  
**Opção B:** Incluir um campo `sample_personas` (array com nome/sexo/idade dos 3 primeiros) na resposta de `/personas/grupos` para evitar carregamento de todos os dados.

**Critério de aceite:**  
- Avatares nos cards são gerados a partir de dados reais de personas do grupo.
- Se o grupo não tiver personas associadas, exibe fallback genérico (comportamento atual).

### REQ-04: Remover helpers de mock que não devem mais existir

Eliminar ou refatorar `getClientName()` e `getSampleCount()` que contêm lógica fictícia.

**Critério de aceite:**  
- `getClientName()` removido ou substituído por leitura direta de `cluster.tags?.[0]`.
- `getSampleCount()` removido; componentes leem `cluster.sample_count ?? cluster.persona_ids?.length ?? 0`.

---

## Escopo técnico

### Frontend (`apps/web`)

| Arquivo | Alteração |
|---------|-----------|
| `features/synthetic-users/components/persona-card-helpers.tsx` | Remover `getClientName()`, `getSampleCount()`. Adaptar `AvatarGroup` para funcionar com dados reais passados via props. |
| `features/synthetic-users/components/PersonaCard.tsx` | Usar `cluster.sample_count ?? cluster.persona_ids?.length ?? 0` para contagem. Condicionar badge à existência de `cluster.tags?.[0]`. Passar `personas` para `AvatarGroup`. |
| `features/synthetic-users/components/PersonaListItem.tsx` | Mesmas correções de contagem e badge. |
| `features/synthetic-users/components/SyntheticUsersGrid.tsx` | Passar `allPersonas` (do hook `usePersonas`) para cada `PersonaCard`/`PersonaListItem` via nova prop. |
| `features/synthetic-users/components/HomePersonasView.tsx` | Ajustar ref a `getSampleCount` no `SelectionToolbar` count (linha 112). |

### Backend (`apps/api-personas-sinteticas-quali`)

| Arquivo | Alteração |
|---------|-----------|
| `db.py` — `listar_grupos()` | (Opcional para REQ-02 Opção B) Adicionar join para retornar tags se forem persistidas. Incluir `nome` das primeiras 3 personas no retorno para avatares (Opção B do REQ-03). |

---

## Fora de escopo

- Criação de entidade "Grupo" como tabela própria no banco (hoje grupo é apenas um campo texto em `personas`).
- Persistência de `tags` no banco (pode ser adicionada futuramente, mas não é blocker).
- Alteração no design visual dos cards.
- Paginação ou performance da listagem.

---

## Decisões pendentes

| # | Questão | Impacto |
|---|---------|---------|
| D1 | A badge deve ser removida dos cards (Opção A) ou precisamos persistir tags? | Define se há alteração no backend ou não. |
| D2 | Avatares: usar dados já carregados no frontend (Opção A) ou enriquecer a resposta do backend? | Define complexidade e performance. |

---

## Complexidade estimada

**Medium** — Mudanças em ~5 arquivos frontend, majoritariamente remoção de lógica fictícia e uso direto dos dados da API. Backend pode permanecer inalterado se Opção A for escolhida para REQ-02 e REQ-03.
