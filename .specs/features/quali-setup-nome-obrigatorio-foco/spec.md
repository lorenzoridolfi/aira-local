# Nome obrigatório antes do foco (Pesquisa Quali) Specification

## Problem Statement

Na página `/quali/setup` (passo "template" do wizard de pesquisa quali), o campo **"Nome da pesquisa"** é opcional. Ao clicar num botão de **foco da pesquisa**, o sistema hoje **auto-preenche** o nome a partir do template (`TEMPLATE_PREFILLS`) quando o campo está vazio e avança direto para o próximo passo. Isso gera pesquisas com nome genérico/inesperado e tira do usuário a decisão consciente sobre o nome. O produto quer que o nome seja informado **explicitamente** antes de prosseguir com o foco.

## Goals

- [ ] Bloquear o avanço ao escolher um foco enquanto o "Nome da pesquisa" estiver vazio (ou só espaços).
- [ ] Informar ao usuário, via toast, que o nome precisa ser preenchido antes de prosseguir.
- [ ] Remover o auto-preenchimento do nome a partir do template (passa a ser código inalcançável).

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Validação dos demais passos (personas, objetivos) | Já possuem suas próprias regras (`onContinue`, botão desabilitado); fora do pedido. |
| Validação de tamanho/formato do nome (mín/máx caracteres, unicidade) | Pedido é apenas "nome informado"; sem requisito de formato. |
| Erro inline abaixo do campo (padrão `BriefingStep`) | Decisão de UX: usar toast, consistente com o restante da página quali. |
| Mudar o campo "Nome da pesquisa" para obrigatório visualmente (asterisco/required) | Não solicitado; a regra é acionada no clique do foco. |

---

## User Stories

### P1: Exigir nome antes de escolher o foco ⭐ MVP

**User Story**: Como usuário criando uma pesquisa quali, quero ser avisado de que preciso informar o nome antes de escolher o foco, para que minha pesquisa não seja criada com um nome genérico que eu não decidi.

**Why P1**: É a totalidade do pedido — sem isso a regra não existe.

**Acceptance Criteria**:

1. WHEN o usuário clica num botão de foco da pesquisa E o campo "Nome da pesquisa" está vazio ou contém apenas espaços THEN o sistema SHALL **impedir** a definição do foco e o avanço para o próximo passo.
2. WHEN o avanço é impedido por nome vazio THEN o sistema SHALL exibir um toast com a mensagem **"Informe o nome da pesquisa antes de escolher o foco."** (PT-BR, sentence case).
3. WHEN o usuário clica num botão de foco da pesquisa E o campo "Nome da pesquisa" possui texto não vazio (após `trim`) THEN o sistema SHALL definir `review.template` com o nome **digitado** (sem aplicar `TEMPLATE_PREFILLS`) e avançar para o passo de objetivos, como hoje.

**Independent Test**: Em `/quali/setup`, no passo template, deixar o nome vazio e clicar em "Percepção de marca" → toast aparece, permanece no passo, nenhum template selecionado. Depois digitar um nome e clicar de novo → avança normalmente.

---

## Edge Cases

- WHEN o nome contém apenas espaços em branco (`"   "`) THEN o sistema SHALL tratar como vazio (validar com `trim()`) e bloquear.
- WHEN o usuário clica repetidamente no foco com nome vazio THEN o sistema SHALL evitar empilhar toasts duplicados (toast com `id` estável, ex.: `"quali-nome-obrigatorio"`).
- WHEN `review` ainda é `null`/indefinido (contexto não carregado) THEN o sistema SHALL manter a guarda atual (`if (!review) return;`) sem quebrar.
- WHEN o nome é preenchido após um bloqueio THEN o clique seguinte no foco SHALL prosseguir sem resíduo do toast anterior.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| QSNF-01 | P1: Bloquear avanço com nome vazio (`trim`) | Execute | Verified |
| QSNF-02 | P1: Toast "Informe o nome da pesquisa antes de escolher o foco." | Execute | Verified |
| QSNF-03 | P1: Selecionar foco com nome usa o nome digitado (sem prefill) | Execute | Verified |
| QSNF-04 | Edge: anti-duplicação de toast (id estável) | Execute | Verified |

**ID format:** `QSNF-[NUMBER]`

**Status values:** Pending → Implementing → Verified

**Coverage:** 4 total, 0 mapeados a tasks (tasks implícitas — escopo Medium, 1 arquivo), 0 não cobertos.

---

## Success Criteria

- [ ] Com nome vazio, clicar em qualquer foco não avança e mostra o toast.
- [ ] Com nome preenchido, clicar no foco avança usando o nome digitado.
- [ ] `TEMPLATE_PREFILLS` não é mais usado para preencher o nome em `selectTemplate`.
- [ ] Teste (Vitest + testing-library) cobre os dois caminhos (bloqueio com toast / avanço com nome).

---

## Notas de Implementação (referência rápida)

- **Arquivo único**: `apps/web/src/features/quali-research/steps/TemplateStep.tsx` — função `selectTemplate` (linhas 24-34).
- **Toast**: `import { toast } from "sonner";` — usar `toast.error(msg, { id: "quali-nome-obrigatorio" })`, consistente com `hooks/use-mutation.ts`.
- **Lógica nova** em `selectTemplate`:
  ```tsx
  const selectTemplate = (label: string) => {
    if (!review) return;
    if (!projectName.trim()) {
      toast.error("Informe o nome da pesquisa antes de escolher o foco.", {
        id: "quali-nome-obrigatorio",
      });
      return;
    }
    setReview({ ...review, template: label, name: projectName });
    onContinue();
  };
  ```
- `TEMPLATE_PREFILLS` deixa de ser referenciado aqui (remover o import se não houver outro uso no arquivo).
- **Teste**: `TemplateStep.test.tsx` em `apps/web/src/features/quali-research/steps/` (jsdom, `vi.mock("sonner")` para asserir o toast). Comando: `cd apps/web && pnpm test`.
- **UX writing** (skill `aira-ux-writing`): mensagem em sentence case, PT-BR, sem CAPSLOCK.
</content>
</invoke>
