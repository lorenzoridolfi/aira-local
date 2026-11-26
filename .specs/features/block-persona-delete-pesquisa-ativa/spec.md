# Bloquear exclusão de persona em pesquisa ativa

## Contexto

Os endpoints `DELETE /personas/{persona_id}` e `POST /personas/bulk-delete` excluem personas sem verificar se estão participando de entrevistas em andamento. Isso pode corromper pesquisas ativas.

## Escopo

**Medium** — ~4 arquivos, mesma lógica já implementada para grupos.

## Requisitos

### REQ-01: Verificar pesquisa ativa antes de excluir persona individual

Ao receber `DELETE /personas/{persona_id}`:

1. Verificar se a persona possui registro em `entrevista_persona_status` vinculado a uma entrevista com `status = "processando"`
2. Se houver → **bloquear** a exclusão

### REQ-02: Verificar pesquisa ativa antes de excluir em massa

Ao receber `POST /personas/bulk-delete`:

1. Para cada persona_id na lista, verificar se está em entrevista ativa
2. Se ao menos uma estiver → **bloquear** a exclusão inteira (não excluir parcialmente)

### REQ-03: Resposta HTTP de bloqueio

- **Status:** `409 Conflict`
- **Body:**
  ```json
  {
    "detail": {
      "message": "Não é possível excluir: há personas participando de pesquisas em andamento.",
      "personas_bloqueadas": ["<persona_id_1>", "<persona_id_2>"],
      "entrevistas_ativas": ["<entrevista_id_1>"]
    }
  }
  ```

### REQ-04: Feedback no frontend

Quando a API retornar `409`:
- Exclusão individual: toast de erro "Não é possível excluir a persona enquanto houver pesquisas em andamento."
- Exclusão em massa (via exclusão de grupo): já tratado pela feature anterior

## Fora do escopo

- Exclusão parcial (excluir só as que não estão em pesquisa) — bloqueia tudo ou nada
- Entrevistas com `status = "pendente"` não bloqueiam

## Referência técnica

| Camada | Arquivo | Função/Trecho |
|--------|---------|---------------|
| Service | `services/persona.py:36` | `deletar_persona()` |
| DB | `db.py:500` | `deletar_persona()` |
| DB | `db.py:523` | `deletar_personas_em_massa()` |
| Route | `routes/personas.py:223` | `DELETE /{persona_id}` |
| Route | `routes/personas.py:235` | `POST /bulk-delete` |
| Frontend | `HomePersonasView.tsx:179` | `onDeletePersona` callback |
