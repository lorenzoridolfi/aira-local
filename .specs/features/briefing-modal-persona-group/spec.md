# Briefing Estruturado para Geração de Grupo de Personas [US-030A]

## Problem Statement

A página `/personas/briefing` (componente `BriefingStep`) já possui todos os campos necessários para o briefing (Nome, Tag, Perfil, Participantes, Contexto). Porém, faltam dois comportamentos exigidos pela US-030A:

1. **Validação com mensagens claras**: Hoje a validação se resume a desabilitar o botão "Continuar" (`canContinue`). O usuário não recebe feedback textual sobre *qual* campo está inválido ou *por quê*.
2. **Persistência de rascunho**: O `ReviewContext` salva em `sessionStorage` somente **após** o submit (clique em "Continuar"). Se o usuário fecha a aba ou navega para outra rota **antes** de submeter, perde tudo que digitou.

## Goals

- [ ] Adicionar mensagens de validação inline nos campos obrigatórios do BriefingStep
- [ ] Persistir automaticamente o rascunho do briefing durante o preenchimento (antes do submit)

## Out of Scope

| Item | Motivo |
| ---- | ------ |
| Criar modal alternativo para o briefing | US-030A usa a página existente `/personas/briefing` |
| Alterar campos existentes (adicionar/remover inputs) | Todos os campos do CA já existem |
| Alterar o slider (range, default, step) | Já está configurado corretamente: min=1, max=20, step=1, default=12 |
| Modificar fluxo pós-briefing (AttributesStep, geração SSE) | Fora de escopo — apenas o step de briefing é afetado |
| Backend de persistência de rascunhos | Rascunho é local (sessionStorage/localStorage) |

---

## Estado Atual (Baseline)

| Campo | Implementado? | Validação atual | Gap |
| ----- | ------------- | --------------- | --- |
| Nome do grupo (Input, max 80) | Sim | `maxLength` nativo + `canContinue` exige `.trim().length > 0` | Sem mensagem de erro visível |
| Tag do grupo (TagPicker, opcional) | Sim | Nenhuma (é opcional) | Nenhum |
| Perfil das personas (Textarea, max 2000) | Sim | `useTokenCounter` exibe contador + `canContinue` bloqueia se "over" | Sem mensagem de erro quando vazio |
| Participantes (Slider 1-20, default 12) | Sim | Range nativo do componente | Nenhum |
| Contexto (Textarea, max 1500, colapsável) | Sim | `maxLength` nativo | Nenhum |
| Persistência de rascunho no preenchimento | **Não** | ReviewContext salva só após submit | Perda de dados se fechar antes de "Continuar" |

---

## User Stories

### P1: Validação de campos com mensagens claras

**User Story**: Como User, quero receber feedback visual claro quando campos obrigatórios estão vazios ou inválidos para entender o que preciso corrigir antes de continuar.

**Why P1**: O botão desabilitado sem explicação causa frustração — o usuário não sabe o que falta.

**Acceptance Criteria**:

1. WHEN User clica "Continuar" com Nome vazio THEN sistema SHALL exibir mensagem "Nome do grupo é obrigatório" abaixo do campo, com estilo `text-destructive text-xs`
2. WHEN User clica "Continuar" com Perfil vazio THEN sistema SHALL exibir mensagem "Perfil das personas é obrigatório" abaixo do campo, com estilo `text-destructive text-xs`
3. WHEN ambos campos estão vazios e User clica "Continuar" THEN sistema SHALL exibir ambas as mensagens simultaneamente e manter foco no primeiro campo inválido (Nome)
4. WHEN User começa a digitar em um campo que exibia erro THEN sistema SHALL remover a mensagem de erro daquele campo imediatamente (validação on-change)
5. WHEN campo Perfil excede 2000 caracteres THEN sistema SHALL manter o comportamento existente (contador "over" + botão desabilitado) — já implementado via `useTokenCounter`
6. WHEN todos os campos obrigatórios estão preenchidos THEN sistema SHALL não exibir nenhuma mensagem de erro e botão "Continuar" fica habilitado — comportamento atual preservado

**Independent Test**: Abrir `/personas/briefing`, clicar "Continuar" sem preencher nada, verificar mensagens em Nome e Perfil. Preencher Nome, confirmar que só a mensagem de Perfil persiste.

---

### P2: Persistência de rascunho durante preenchimento

**User Story**: Como User, quero que meu progresso no briefing seja salvo automaticamente enquanto digito para não perder o trabalho se fechar a aba ou navegar acidentalmente.

**Why P2**: Protege contra frustração; complementa a persistência pós-submit que já existe no ReviewContext.

**Acceptance Criteria**:

1. WHEN User altera qualquer campo do briefing THEN sistema SHALL persistir o estado atual em `sessionStorage` com chave dedicada (ex.: `aira:briefing-draft`) após debounce de 500ms
2. WHEN User abre `/personas/briefing` e existe rascunho salvo THEN sistema SHALL restaurar os campos com os valores do rascunho (prioridade: rascunho > ReviewContext > defaults)
3. WHEN User restaura de rascunho THEN sistema SHALL exibir toast informativo discreto ("Rascunho restaurado") via `sonner`
4. WHEN User clica "Continuar" com sucesso (avança para AttributesStep) THEN sistema SHALL limpar o rascunho de sessionStorage (dados já estão no ReviewContext)
5. WHEN dados no sessionStorage estão corrompidos (JSON inválido) THEN sistema SHALL descartá-los silenciosamente e iniciar com valores default

**Independent Test**: Preencher Nome + Perfil, fechar aba, reabrir `/personas/briefing`, confirmar restauração com toast.

---

## Edge Cases

- WHEN sessionStorage não está disponível (modo privado em alguns browsers antigos) THEN sistema SHALL operar normalmente sem persistência de rascunho (try/catch, sem erro visível)
- WHEN User navega de volta ao BriefingStep via sidebar (edit flow) THEN sistema SHALL usar o estado do `ReviewContext` (que já foi submetido), não o rascunho — o rascunho é para o cenário de "nunca chegou a submeter"
- WHEN rascunho existe mas ReviewContext também tem dados (edit flow: startAt !== "briefing") THEN sistema SHALL preferir ReviewContext (dados já confirmados) e ignorar rascunho

---

## Decisões Técnicas (Frontend)

| Decisão | Escolha | Justificativa |
| ------- | ------- | ------------- |
| Onde implementar validação | Dentro de `BriefingStep.tsx` com estado local `errors` | Mantém pattern existente de `useState` local; evita adicionar react-hook-form |
| Trigger da validação | On-submit (click "Continuar") + clear on-change | UX padrão: não irrita com erros prematuros, mas responde ao corrigir |
| Storage do rascunho | `sessionStorage` com chave `aira:briefing-draft` | Consistente com `ReviewContext` que já usa sessionStorage; rascunho morre ao fechar browser (intenção correta) |
| Debounce do rascunho | 500ms após última alteração de campo | Evita writes excessivos sem risco de perda |
| Prioridade de inicialização | `ReviewContext` (edit) > rascunho (draft) > defaults | Edit flow sempre prevalece; rascunho só para "primeira vez, nunca submeteu" |
| Componentes de UI | Reutilizar patterns existentes: `text-destructive text-xs`, `toast` do sonner | Zero dependências novas |

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| BPGP-01 | P1: Mensagem de erro — Nome vazio | Specify | Pending |
| BPGP-02 | P1: Mensagem de erro — Perfil vazio | Specify | Pending |
| BPGP-03 | P1: Exibição simultânea + foco no primeiro | Specify | Pending |
| BPGP-04 | P1: Clear on-change | Specify | Pending |
| BPGP-05 | P2: Persistência automática (debounce 500ms) | Specify | Pending |
| BPGP-06 | P2: Restauração ao abrir página | Specify | Pending |
| BPGP-07 | P2: Toast "Rascunho restaurado" | Specify | Pending |
| BPGP-08 | P2: Limpar rascunho após submit | Specify | Pending |
| BPGP-09 | Edge: Graceful degradation sessionStorage | Specify | Pending |
| BPGP-10 | Edge: Edit flow prefere ReviewContext | Specify | Pending |

**ID format:** `BPGP` = Briefing Personas Group Page

**Coverage:** 10 total, 0 mapped to tasks, 10 unmapped

---

## Success Criteria

- [ ] User vê mensagem clara ao tentar continuar com campos obrigatórios vazios
- [ ] Mensagens desaparecem assim que o campo é preenchido
- [ ] Rascunho é restaurado corretamente após fechar e reabrir a página (antes do submit)
- [ ] Edit flow (volta pela sidebar) não é afetado pela feature de rascunho
- [ ] Zero regressão no fluxo existente: Continuar → Attributes → Gerar
