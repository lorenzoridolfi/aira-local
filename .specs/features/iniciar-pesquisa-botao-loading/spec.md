# Spec — Estado de carregamento do botão "Iniciar pesquisa"

> **Status:** ✅ Implementada (parte 1 — botão) | 🔧 Em andamento (parte 2 — congelar questionário)

**Feature:** `iniciar-pesquisa-botao-loading`
**Escopo:** Medium (frontend, 4 arquivos)
**Página:** `/quali/forms` (`apps/web/src/features/forms/QualiFormsView.tsx`)
**Relacionada a:** [[iniciar-pesquisa-frontend-v2]], [[research-resultados-reais]]

---

## Parte 1 — Estado de carregamento do botão (concluída)

### Problema
O disparo do stream SSE `POST /personas/entrevistas/v2/iniciar` é assíncrono e leva segundos
até o evento terminal `type === "done"`. O botão ficava habilitado e com ícone estático
`PlayCircle`, sem feedback e permitindo cliques repetidos.

### Comportamento (implementado)
Enquanto `isStarting = isProcessing && processingKind === "interviews"`:
- **RF-01** — Botão "Iniciar pesquisa" desabilitado.
- **RF-02** — Ícone `PlayCircle` → `Loader2` com `animate-spin`.
- **RF-03** — Ao receber `done`/`error`, volta ao estado normal.
- **RF-04** — Vale para as duas instâncias (desktop + CTA mobile).

---

## Parte 2 — Congelar o questionário durante o disparo

### Problema
Os botões de editar/remover (e demais affordances de mutação) do questionário continuam
habilitados durante o disparo da pesquisa, permitindo alterar o roteiro que já está sendo
enviado ao backend.

### Decisões (discuss)
- **Gatilho:** desabilitar **somente durante o disparo** (`isStarting`) — **não** quando a
  validação falha (questionário vazio / sem participantes), pois isso travaria o usuário sem
  poder corrigir o questionário.
- **Escopo:** congelar o **questionário inteiro**, não só editar/remover.

### Comportamento esperado
Enquanto `isStarting === true`, no painel do questionário:
- **RF-05** — Botões de **editar** (lápis) e **remover** (lixeira) de cada pergunta desabilitados.
- **RF-06** — Botão **"Adicionar pergunta"** desabilitado.
- **RF-07** — Botão **"Adicionar bloco"** desabilitado.
- **RF-08** — Edição do **nome do bloco** (lápis + clique no título) desabilitada.
- **RF-09** — Ao receber `done`/`error`, todas as affordances reabilitam.
- **Não-objetivo:** alternar entre blocos (navegação/visualização) permanece liberado.

### Implementação — prop drilling de `disabled`
Propagar um booleano `disabled` (default `false`) pela cadeia:

```
QualiFormsView (disabled={isStarting})
  └─ QuestionnaireTabContent (disabled)
       └─ QuestionnaireSection (disabled)  → desabilita "Adicionar bloco"
            └─ GroupQuestionsPanel (disabled) → desabilita editar/remover/add pergunta/editar label
```

Arquivos:
- `apps/web/src/features/forms/QualiFormsView.tsx`
- `apps/web/src/features/forms/components/QuestionnaireTabContent.tsx`
- `apps/web/src/features/forms/components/QuestionnaireSection.tsx`
- `apps/web/src/features/users/components/GroupQuestionsPanel.tsx`

### Não-objetivos
- Não tocar no hook `useIniciarPesquisa`, no serviço SSE nem no `ReviewContext`.
- Não alterar o texto dos botões.

### Critérios de aceite
1. Ao clicar em "Iniciar pesquisa", todo o questionário fica somente-leitura (editar, remover,
   adicionar pergunta, adicionar bloco, renomear bloco desabilitados).
2. Em `done`/`error`, o questionário volta a ser editável.
3. Com validação falhando (sem disparo em curso), o questionário permanece editável.
4. Alternar entre blocos continua funcionando durante o disparo.
