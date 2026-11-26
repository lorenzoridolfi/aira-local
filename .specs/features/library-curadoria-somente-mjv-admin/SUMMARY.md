# SUMMARY — Curadoria da Biblioteca restrita ao mjv-admin

**Status:** implementado na árvore de trabalho, **não commitado**
**Data:** 2026-09-15

## O que mudou

As três ações de curadoria da Biblioteca passaram a exigir o papel `mjv-admin`:
`Criar squad`, o botão de criação de perfil (nas três sub-abas) e o envio de arquivo em
Conhecimento. Para os demais papéis os controles **não são renderizados** (D-4).

O critério mora em `canCurateLibrary()` (`providers/app-role.ts`) — uma linha para trocar
o conjunto de papéis autorizados (G4).

## Arquivos

| Arquivo | O quê |
|---|---|
| `apps/web/src/providers/app-role.ts` | `canCurateLibrary()` puro + hook `useCanCurateLibrary()` (aditivo) |
| `apps/web/src/providers/app-role.test.ts` | 7 casos: admin libera, os 4 outros papéis e a ausência de papel barram |
| `apps/web/src/features/aira-squad/LibraryView.tsx` | resolve o gate uma vez; esconde as 3 ações; passa `canUpload` ao explorer |
| `apps/web/src/features/aira-squad/LibraryView.test.tsx` | 5 casos novos (4 negativos + 1 positivo) |
| `apps/web/src/features/knowledge/KnowledgeExplorer.tsx` | `canUpload` obrigatória; fecha as 3 portas de envio |
| `apps/web/src/features/knowledge/KnowledgeExplorer.test.tsx` | 5 casos novos (menu de contexto, input, dropzone) |

## Verificação

```
pnpm --filter web typecheck        → limpo (0 erro)
npx tsc -b (o que o pipeline roda) → exit 0
pnpm --filter web test             → 3449 passed | 2 failed
```

As 2 falhas são **pré-existentes em `develop`**, em
`features/aira-squad/library/SquadSessionCard.test.tsx` (subtítulo de receita
"Ideation workshop"). Falham em isolamento, `git diff HEAD -- .../library/` é vazio e o
componente sob teste não importa nenhum arquivo deste diff.

### Prova de que os testes pegam a regressão

Mutação temporária removendo o gate dos 4 pontos → **6 de 6** casos negativos ficaram
vermelhos. Código restaurado de cópia e conferido por `diff` (não por `git checkout`).

## Roteiro de tela (pendente — precisa de dois logins)

Não foi possível conferir na tela: o `AuthProvider` não tem atalho de dev-login local e o
controle do navegador não estava disponível nesta sessão.

Com um usuário **mjv-admin**:
1. `/canvas/library/squads` → `+ Criar squad` visível, abre o dialog
2. `/canvas/library/profiles` → botão de criação nas 3 sub-abas (Experts, Stakeholders,
   Personas Sintéticas)
3. `/canvas/library/knowledge` → `Enviar arquivo` no header; clique direito no fundo
   oferece `Enviar arquivo`; arrastar um arquivo acende "Solte os arquivos aqui"

Com um usuário **customer-admin** (ou `mjv-member`), nas mesmas três rotas:
4. nenhum dos botões acima aparece
5. clique direito no fundo mostra só `Nova pasta`
6. arrastar arquivo **não** acende o overlay e soltar não adiciona card
7. buscar, navegar a árvore, abrir o detalhe de um doc e baixar continuam funcionando

## Fora do escopo (consciente)

- **Gate de servidor.** Este é de UI. O acervo de conhecimento do front é local/mock e não
  há rota de upload a proteger hoje; quando houver, o gate de backend é obrigatório —
  esconder botão não é controle de acesso.
- Editar/excluir squad, perfil ou documento; criar/renomear/mover pasta.
- `useCanManageSquad()` segue como está, sem uso (D-1).
