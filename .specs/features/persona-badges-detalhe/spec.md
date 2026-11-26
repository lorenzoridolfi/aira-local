# Persona Badges no Detalhe (`GET /personas/{id}`) Specification

## Problem Statement

O `PersonaExplorerModal` exibe os badges "selecionados para gerar a persona" a partir da
prop `cluster.attributes` (o `PersonaGroup` carregado por `GET /personas/grupos`). Quando o
modal é aberto sem um `cluster` populado (acesso direto por URL, reload, ou fluxos que não
carregam o grupo), os badges somem — porque o detalhe da persona (`GET /personas/{id}`) não
os carrega: `_perfil_from_dados` devolve `badges: None` e ignora os atributos usados na geração.

Cada persona já armazena, no seu `dados` JSON, os badges concretos que foram usados para
gerá-la (`atributos_comportamentais`: lista de `{id, nome, valor}`). O objetivo é expor esses
badges no endpoint de detalhe e fazer o modal consumi-los diretamente do detalhe.

## Goals

- [ ] `GET /personas/{id}` retorna, no campo `badges`, os atributos comportamentais usados para
      gerar aquela persona (per-persona), formatados como strings legíveis.
- [ ] O `PersonaExplorerModal` passa a exibir os badges **somente** a partir do detalhe da
      persona (`selectedUser.badges`), sem depender da prop `cluster.attributes`.

## Out of Scope

| Feature | Motivo |
| --- | --- |
| Alterar a geração/persistência dos atributos | Os dados já estão salvos em `dados.atributos_comportamentais`; só falta expô-los. |
| Mudar `GET /personas/grupos` ou o card de grupo | O grupo continua com seus `attributes`; a mudança é no detalhe da persona + modal. |
| Retornar `atributos_definidos` (definição do grupo) | Escopo é o badge concreto per-persona; a definição do grupo é global, não "usada para gerar esta persona". |

---

## User Stories

### P1: Badges da persona vêm do detalhe ⭐ MVP

**User Story**: Como usuário que abre o perfil de uma persona, quero ver os badges que foram
usados para gerá-la carregados junto do próprio perfil, para que apareçam de forma consistente
independente de como o modal foi aberto.

**Why P1**: É o comportamento pedido — hoje os badges somem quando o grupo não está carregado.

**Acceptance Criteria**:

1. WHEN o cliente chama `GET /personas/{id}` de uma persona que tem
   `dados.atributos_comportamentais` THEN a resposta SHALL incluir `badges` com uma string por
   atributo contendo **apenas o `valor`** (ex.: `"Maximizador"`).
2. WHEN a persona não tem `atributos_comportamentais` (ou está vazio) THEN `badges` SHALL ser
   `null`/omitido (comportamento atual preservado, sem quebrar o shape).
3. WHEN o `PersonaExplorerModal` renderiza uma persona com `badges` THEN SHALL exibir esses
   badges lidos de `selectedUser.badges`, sem usar `cluster.attributes`.
4. WHEN a persona não tem `badges` THEN o modal SHALL exibir o conjunto demográfico legado
   (sexo, classe, escolaridade, estado civil, filhos) — fallback atual mantido.

**Independent Test**: Abrir o modal de uma persona por URL direta (sem passar `cluster`) e
verificar que os badges comportamentais aparecem.

---

## Edge Cases

- WHEN `atributos_comportamentais` tem item sem `valor` ou sem `nome` THEN o backend SHALL
  ignorar esse item (não gerar string quebrada tipo `"Nome: "` ou `": Valor"`).
- WHEN `atributos_comportamentais` não é uma lista (dado legado corrompido) THEN o backend
  SHALL tratar defensivamente e devolver `badges: null` (padrão do `_perfil_from_dados`).

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| PBADGE-01 | P1: badges no `GET /personas/{id}` | Execute | Verified |
| PBADGE-02 | P1: modal consome badges só do detalhe | Execute | Verified |

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

---

## Design (inline — feature Medium)

### Backend — `apps/api-personas-sinteticas-quali/db.py`

`_perfil_from_dados(...)` (função que monta o `PersonaDetalheResponse`):

- Trocar `"badges": None` por um helper que lê `dados.get("atributos_comportamentais")`.
- Shape de origem: `[{"id": "estilo_decisao", "nome": "Estilo Decisao", "valor": "Maximizador"}, ...]`
  (montado em `gerador_personas.py:680`).
- Mapear para `List[str]`: `f"{nome}: {valor}"` para cada item com `nome` e `valor` truthy.
- Se a lista resultante for vazia → `None` (mantém o fallback demográfico do front).
- Acesso defensivo (item não-dict, campo ausente) consistente com o resto da função.

Contrato do schema já suporta: `PersonaDetalheResponse.badges: Optional[List[str]]`
(`schemas_personas.py:790`). Sem migração, sem mudança de schema.

### Frontend — `apps/web/src/features/synthetic-users/components/PersonaExplorerModal.tsx`

Bloco de badges em `ProfileContent` (linhas ~158-205):

- Remover a dependência de `groupAttributes`/`cluster.attributes` (o cálculo de
  `demographic`/`behavioral`/`visibleAttrs`/`hiddenAttrs` e o accordion "Mais atributos"
  associado a esses atributos do grupo).
- Manter a lógica atual: `user.badges?.length ? render badges : fallback demográfico legado`.
- Remover a prop `groupAttributes` de `ProfileContent` e o `groupAttributes={cluster?.attributes}`
  no ponto de uso (linha ~341). O import de `AttributeChip` deixa de ser necessário.

`usePersonaDetalhe` já repassa `res` direto (`res => res`), então `badges` flui sem mudança de hook.
`PersonaProfile.badges?: string[]` já existe (`features/users/types.ts:50`).

### Arquivos afetados

1. `apps/api-personas-sinteticas-quali/db.py` — `_perfil_from_dados` (populate `badges`).
2. `apps/web/src/features/synthetic-users/components/PersonaExplorerModal.tsx` — badges só do detalhe.

### Testes

- Backend: teste de `_perfil_from_dados`/`obter_persona` verificando `badges` a partir de
  `atributos_comportamentais` (caso feliz, lista vazia → None, item sem valor ignorado).
  Runner: pytest (ver `tests/test_persona_service.py`).

---

## Success Criteria

- [ ] `GET /personas/{id}` de uma persona gerada com atributos comportamentais retorna `badges` preenchido.
- [ ] Modal exibe os badges corretos abrindo a persona sem `cluster` (URL direta/reload).
- [ ] Nenhuma regressão no fallback demográfico quando `badges` está ausente.
