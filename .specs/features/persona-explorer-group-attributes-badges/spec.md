# Spec: Exibir atributos do grupo como badges no PersonaExplorerModal

**Scope:** Medium — 1-2 arquivos, front-end only  
**Design:** Skip (inline)  
**Tasks:** Skip (≤3 passos implícitos)

---

## Contexto

O `PersonaExplorerModal` exibe o perfil de uma persona selecionada, incluindo uma seção de **badges** (linha 153-168 do componente). Atualmente, os badges mostram apenas dados individuais da persona (`user.badges` ou fallback demográfico).

O componente já recebe `cluster: PersonaGroup | null` como prop, e `PersonaGroup.attributes` contém um array de `AttributeChip[]` com os atributos configurados para o grupo (ex: "Faixa etária: 25-35", "Classe: B").

**Objetivo:** Passar `cluster.attributes` para `ProfileContent` e renderizá-los como badges extras junto aos badges individuais da persona.

---

## Requisitos

| ID | Requisito | Prioridade |
|----|-----------|------------|
| R1 | `ProfileContent` recebe uma nova prop opcional `groupAttributes?: AttributeChip[]` | Must |
| R2 | Quando `groupAttributes` está presente e não-vazio, renderizar cada atributo como um `<Badge>` na mesma seção de badges existente | Must |
| R3 | O texto exibido no badge do grupo segue o formato `"{label}: {value}"` de cada `AttributeChip` | Must |
| R4 | Badges do grupo aparecem **após** os badges individuais da persona (ou após o fallback demográfico) | Must |
| R5 | Badges do grupo usam `variant="outline"` para diferenciá-los visualmente dos badges individuais (`variant="default"`) | Should |
| R6 | Quando `cluster` é `null` ou `cluster.attributes` é vazio/undefined, nenhum badge extra é renderizado (comportamento atual inalterado) | Must |
| R7 | Zero mudança no backend — feature é puramente front-end | Must |

---

## Escopo de arquivos

| Arquivo | Mudança |
|---------|---------|
| `apps/web/src/features/synthetic-users/components/PersonaExplorerModal.tsx` | Adicionar prop `groupAttributes` em `ProfileContent`, passar `cluster?.attributes` na chamada, renderizar badges extras |

---

## Fora de escopo

- Alterar a API ou modelo de dados no backend
- Persistir atributos do grupo na persona
- Criar seção visual separada (abordagem 2)
- Modificar o `PersonaMiniCard` na sidebar
- Alterar `PersonaProfileSections`

---

## Critério de aceite

1. Ao abrir o modal de um grupo que possui `attributes`, os badges do grupo aparecem ao lado dos badges individuais da persona
2. Badges do grupo são visualmente distintos (outline vs filled)
3. Ao abrir modal de um grupo sem `attributes`, comportamento idêntico ao atual
4. Nenhuma regressão visual nos badges individuais existentes
