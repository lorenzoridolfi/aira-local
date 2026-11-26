# Bloquear exclusão de grupo com personas em pesquisa ativa

## Contexto

O endpoint `DELETE /personas/grupos/{grupo_id}` atualmente exclui o grupo sem nenhuma validação de dependências. Se alguma persona do grupo estiver participando de uma entrevista (pesquisa) em andamento (`status = "processando"`), a exclusão pode corromper o fluxo da pesquisa.

## Escopo

**Medium** — ~4 arquivos, lógica clara, sem decisão arquitetural nova.

## Requisitos

### REQ-01: Verificar pesquisas ativas antes de excluir grupo

Ao receber `DELETE /personas/grupos/{grupo_id}`, antes de executar a exclusão:

1. Buscar todas as personas que pertencem ao grupo (`Persona.grupo_id == grupo_id`)
2. Verificar se alguma dessas personas possui registro em `entrevista_persona_status` com uma entrevista cujo `status` seja `"processando"` (tabela `entrevistas`)
3. Se houver ao menos uma persona vinculada a uma pesquisa ativa → **bloquear** a exclusão

### REQ-02: Resposta HTTP de bloqueio

Quando a exclusão for bloqueada:

- **Status:** `409 Conflict`
- **Body:**
  ```json
  {
    "detail": "Não é possível excluir o grupo: há personas participando de pesquisas em andamento.",
    "entrevistas_ativas": ["<entrevista_id_1>", "<entrevista_id_2>"]
  }
  ```

### REQ-03: Comportamento quando não há bloqueio

Se nenhuma persona do grupo estiver em pesquisa ativa (`processando`), o comportamento atual permanece inalterado (desvincula personas do grupo e exclui o grupo, retornando `204 No Content`).

### REQ-04: Feedback no frontend

Quando a API retornar `409`, o frontend deve exibir um toast de erro com a mensagem:
> "Não é possível excluir o grupo enquanto houver pesquisas em andamento."

## Fora do escopo

- Bloquear edição de grupo com pesquisas ativas (apenas exclusão)
- Bloquear exclusão individual de persona em pesquisa ativa (feature separada se necessária)
- Considerar entrevistas com `status = "pendente"` como bloqueantes (apenas "processando" bloqueia)

## Referência técnica

| Camada | Arquivo | Função/Trecho |
|--------|---------|---------------|
| DB | `db.py:428` | `deletar_grupo()` |
| Route | `routes/personas.py:85` | `DELETE /grupos/{grupo_id}` |
| Model | `models.py:108` | `EntrevistaPersonaStatus` |
| Model | `models.py:48` | `Entrevista` (campo `status`) |
| Frontend | `personas-api.ts:67` | `deleteGrupo()` |
