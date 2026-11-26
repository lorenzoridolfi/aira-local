---
tipo: entidade
tags: [composicao, squad-studio, front, v4]
aliases: [Squad Studio, Studio, Estúdio, Workflows, Plano, Compor, Editor de squad]
data: 2026-11-03
versao: v4
fontes:
  - apps/web/src/features/aira-squad/studio/studio-routes.ts
  - apps/web/src/features/aira-squad/studio/StudioGuard.tsx
  - apps/web/src/features/aira-squad/studio/compose/ComposeView.tsx
  - apps/web/src/features/aira-squad/studio/compose/WorkflowBand.tsx
  - apps/web/src/features/aira-squad/studio/compose/CodeView.tsx
  - apps/web/src/features/aira-squad/studio/compose/StudioClientSwitcher.tsx
  - apps/web/src/features/aira-squad/studio/compose/ValidationDialog.tsx
  - apps/web/src/features/aira-squad/studio/plan/plan-nav.ts
  - apps/web/src/features/aira-squad/studio/plan/PlanContent.tsx
  - apps/web/src/features/aira-squad/studio/create/CreateSquadDialog.tsx
  - apps/web/src/features/aira-squad/studio/lib/criar-squad-v3.ts
  - apps/web/src/features/aira-squad/studio/lib/salvar-fases-v3.ts
  - apps/web/src/features/aira-squad/studio/lib/studio-api.ts
  - apps/web/src/features/aira-squad/studio/lib/studio-validate.ts
  - apps/web/src/features/aira-squad/studio/lib/use-duplicate-squad.ts
  - apps/web/src/features/aira-squad/studio/lib/use-arquivo-de-squads.ts
  - apps/web/src/features/aira-squad/studio/lib/corpus-files.ts
  - apps/web/src/features/aira-squad/library/library-nav.ts
  - apps/web/src/features/aira-squad/components/SquadExplorerModal.tsx
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/studio_squads_router.py
  - apps/api-ai-squad/docs/decisions.md (A-2, A-7, AD-11, AD-15, AD-19, AD-20, AD-21)
  - docs/handoff-backend/42-integrar-a-flint-na-develop.md (o que a tela chama e o motor ainda não tem: notas 40, 41 e 44)
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/compor.md
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/plano.md
  - .tasks/STATUS.md
---

# Squad Studio

> [!abstract] Em uma frase
> O Squad Studio é a tela onde a MJV monta, ajusta e publica squads: uma lista de squads com ficha, e para cada squad um plano em cinco blocos que vai da decisão ao entregável.

## Para que serve

É a superfície de autoria da plataforma. Quem roda sessões usa a home e a sala; quem **compõe** os squads usa o Studio. Só administradores da MJV entram.

No Studio se faz quatro coisas:

1. **Achar e organizar squads**: a lista, filtrada por situação e por cliente.
2. **Criar ou copiar um squad**: começa por uma pergunta, "Que decisão este squad ajuda a tomar?".
3. **Compor o squad** no plano (o Workflows): decisão, agentes, processo, entregável e conferência.
4. **Salvar e publicar**: o squad fica em rascunho até tudo obrigatório estar preenchido, e aí vai ao ar.

As bibliotecas que o squad usa (agentes, dossiês, métodos e componentes do entregável) também moram no Studio, cada uma na sua aba.

## Como funciona

```mermaid
flowchart TD
  L["Lista de squads<br/>Todas · Ativas · Rascunhos · Arquivados"] -- "Criar squad" --> C["Novo squad<br/>a decisão"]
  C -- "Montar do zero" --> W
  C -- "Copiar e adaptar squads" --> W
  L -- "ficha · Editar Workflow" --> W["Workflows do squad"]
  W --> P["Plano<br/>5 blocos"]
  W --> K["Code<br/>o squad em texto"]
  P -- "Salvar squad" --> A["Ativa"]
  P -- "Salvar rascunho" --> R["Rascunho<br/>com pendências"]
```

### O header

As abas do header mudam com o lugar:

| Onde a pessoa está | Abas |
|---|---|
| Com um cliente escolhido, na aba dele | **Squads do <cliente>** e **Squad Studio** |
| Nas bibliotecas | **Squad Studio**, **Agentes**, **Dossiês**, **Métodos**, **Entregável** |

À direita fica o **seletor de cliente**. Ele é um filtro da lista de squads, não troca o cliente da plataforma. Sem cliente, o admin vê **Nenhum cliente**. Com um cliente, as abas **Todas**, **Ativas** e **Rascunhos** mostram só os squads associados a ele.

### A lista e a ficha

A aba **Squad Studio** é a estante: busca (**Buscar squad**), **Criar squad** e as abas **Todas · Ativas · Rascunhos · Arquivados**. Abrir um squad mostra a ficha: nome, descrição, processo, entregável, **Clientes associados**, e as ações **Editar Workflow**, **Editar conteúdo** (nome e descrição ali mesmo), **Duplicar**, **Arquivar** e **Excluir**.

- **Duplicar** cria "<nome> (cópia)" em rascunho, com elenco, processo e entregável, sem registrar de onde veio.
- **Arquivar** não pergunta e se desfaz na aba **Arquivados** (**Restaurar**).
- **Excluir** pergunta sempre ("Excluir este squad?") e apaga de vez. Squad que já rodou sessão não se exclui.
- Marcar vários cards abre **Arquivar** e **Excluir** na trilha.

### Criar squad

O diálogo **Novo squad** pede a decisão e oferece duas portas: **Montar do zero** ou **Copiar e adaptar squads** (a lista de squads que já rodam, ordenada pela decisão). O squad nasce na tela, como rascunho. Ele só vai ao banco na primeira gravação: o **Sugerir squad**, o **Continuar** de um bloco ou o **Salvar**. Nessa hora o nome é obrigatório, porque o endereço do squad sai dele.

### O Workflows: Plano e Code

O Workflows tem duas vistas do mesmo rascunho, escolhidas no topo da coluna lateral: **Plano** e **Code**. A coluna lateral mostra o sumário do plano, com os blocos e, dentro do Processo, as fases.

**O plano tem cinco blocos**, um por tela, que deslizam na ordem:

| # | Sumário | Título do bloco | O que se responde | Ação do bloco |
|---|---|---|---|---|
| 1 | Sobre | **Objetivo central** | **Decisão que esta sessão apoia**, **Objetivo final**, **Resultado esperado**, **Contexto** | **Sugerir squad** ([[compositor]]; o compositor no servidor é 🎯; com processo na tela, vai completar só os assentos vagos) |
| 2 | Agentes | **Agentes** | a mesa: orquestrador e assentos; **Regras do squad**; **Sites de pesquisa** | **Continuar** |
| 3 | Processo | **O processo** | as fases, uma aberta por vez | **Continuar** |
| 4 | Entregável | **O que a sessão entrega** | a Estrutura do entregável, sobre o documento desenhado | **Editar** / **Concluir edição**, ou **Escolher template**; **Continuar** |
| 5 | Verificação | **Quem confere o entregável** | **Verificação final** e **Roteiro de chat** (o motor do roteiro é 🎯) | |

🎯 = alvo nesta branch: a tela existe; o motor ainda não faz (spec em `docs/handoff-backend/`).

Cada **Continuar** grava a parte daquele bloco antes de deslizar. O bloco seguinte só aparece quando o anterior pode ser respondido: sem decisão, o plano mostra só o bloco 1.

**A vista Code** mostra o squad como dois arquivos de texto (o manifesto e o processo) e aceita edição direta: o texto válido volta para o rascunho. É a única tela para campos sem formulário, como a descrição longa e as rodadas da fase.

### A aba Entregável

Fora do plano, a aba **Entregável** é a biblioteca do entregável, com as seções **Estrutura** e **Componentes**. O nome da Estrutura e a conferência dela no salvar são 🎯 (AD-37, `docs/handoff-backend/40`). A Estrutura do squad aberto se edita ali ou no **Editar** do bloco 4. O que é a Estrutura e como ela vira o documento está em [[entregavel]] e [[modulo]].

### Salvar, pendências e publicar

O botão do header segue o estado do squad:

| Situação | Botão | O que faz | Aviso |
|---|---|---|---|
| Falta algo obrigatório | **Salvar rascunho** + **Ver N pendências** | grava; o squad fica, ou volta, a Rascunho | **Rascunho salvo** |
| Tudo obrigatório preenchido | **Salvar squad** | grava e põe no ar | **Squad salvo**: "O squad passa a Ativa e já roda nas sessões." ou "A versão nova já está no ar." |
| Nada mudou | apagado | | |

**Ver N pendências** abre a **Revisão da composição**: os erros que impedem a publicação, cada um com **Ir para o campo**, e as recomendações, com **Ajustar** e **Dispensar**. Exemplos de erro: "O squad está sem nome.", "O squad não tem agentes.", "O processo não tem fases.", "Ninguém do elenco traz o componente X." O servidor confere de novo ao publicar.

A validação humana de cada fase também se liga aqui, no cartão **A fase tem validação humana (HITL)?** do bloco 3; o comportamento está em [[validacao-humana]].

## O que a pessoa vê na tela

Ver as seções acima: o header com o seletor de cliente, a estante com quatro abas, a ficha com cinco ações, o Workflows com **Plano** e **Code**, os cinco blocos, o botão **Salvar squad** ou **Salvar rascunho** e a **Revisão da composição**. A jornada de ponta a ponta está em [[criar-um-squad]].

## Limites de hoje

| Peça | Estado | Nota |
|---|---|---|
| Lista, filtros, ficha, criar, duplicar, arquivar, restaurar, excluir | ✅ | |
| Plano em cinco blocos, gravação por bloco, Salvar squad e Salvar rascunho | ✅ | |
| Revisão da composição | ✅ | A revisão é da tela; o servidor só confere fases, assentos e referências ao publicar |
| Sugerir squad pelo compositor do servidor | 🎯 | A tela existe; o motor é 🎯 (AD-42, `docs/handoff-backend/44`). Hoje o botão cai sempre na proposta de exemplo montada na própria tela. Ver [[compositor]] |
| Roteiro de chat no bloco 5 | 🎯 | A tela existe; o motor é 🎯 (AD-39, AD-40, `docs/handoff-backend/41`) |
| Estrutura com nome e conferência no salvar | 🎯 | A tela existe; o motor é 🎯 (AD-37, `docs/handoff-backend/40`) |
| Completar os assentos vagos pelo Sugerir squad | 🎯 | A tela existe; o motor é 🎯 (AD-49, `docs/handoff-backend/44`): com processo na tela, o Sugerir squad só vai escolher quem senta nos papéis do processo de origem que a mesa não ocupa; sem vago, avisa e não muda nada |
| Squad ativo editado vai ao ar a cada gravação | 🟡 | Sobre um squad ativo, o **Continuar** de cada bloco já publica uma versão nova |
| Vista Code | 🟡 | Mostra os caminhos de arquivo do motor antigo (`crew_data/...`); a v4 não lê esses arquivos, é só uma forma de ler e editar o rascunho |
| Voltar a uma versão antiga, ver histórico de versões | 🎯 | Só pela rota do admin |
| Nível de raciocínio, sites de pesquisa, busca na web por fase | 🎯 | A tela mostra e a v4 não grava |
| Criar squad sem salvar | 🟡 | Observado em 01/11 (STATUS): visitas a Criar squad deixaram rascunhos em branco no servidor. Não confirmado no código, que só grava no primeiro gesto que grava |

## Relações

- [[squad]], [[fase]], [[assento]]: o que o Studio compõe.
- [[chaves-do-squad]], [[chaves-da-fase]], [[chaves-do-assento]]: campo a campo.
- [[compositor]]: o **Sugerir squad**.
- [[entregavel]], [[modulo]], [[roteiro-de-chat]], [[verificacao]]: blocos 4 e 5.
- [[audiencia]] e [[camada-do-cliente]]: clientes associados e a aba do cliente.
- [[agente]], [[metodo]], [[dossie]], [[acervo]]: as bibliotecas do Studio.
- [[01-autoria]]: a chain da composição.
- [[criar-um-squad]]: a jornada de negócio.

> [!example]- Para devs e agentes de IA
> **Rotas do front** (`studio-routes.ts`): `/canvas/studio/squads` (lista), `/canvas/studio/squads/:slug` (ficha), `/canvas/studio/squads/:slug/workflow` (plano), `/canvas/studio/squads/:slug/deliverable`, `/canvas/studio/{agents,dossiers,methods,deliverable,client}`, `/canvas/studio/squads/new` (cria em branco sem pergunta). Só `mjv-admin` (`StudioGuard`, A-2).
>
> **Peças**: `compose/ComposeView.tsx` (header, abas, estante, Workflows, `AcaoDoSquad`), `compose/WorkflowBand.tsx` (Plano · Code), `compose/CodeView.tsx` + `lib/corpus-files.ts`, `plan/PlanContent.tsx` (os cinco blocos), `plan/plan-nav.ts` (`PLAN_NAV`: `sobre`, `mesa`, `processo`, `entregavel`, `verificacao`), `plan/PlanOutline.tsx` (sumário), `compose/ValidationDialog.tsx` + `lib/studio-validate.ts`, `compose/StudioClientSwitcher.tsx`, `create/CreateSquadDialog.tsx`, `lib/use-duplicate-squad.ts`, `lib/use-arquivo-de-squads.ts`.
>
> **HTTP que a tela usa**:
> - criar: `POST /squad/v1/squads` (`criar-squad-v3.ts`; 409 de slug tenta `squad-novo-2`… até 20 vezes); nasce `draft` (AD-21).
> - gravar bloco e salvar: `GET /squad/v1/squad/{x}` → mescla → `PUT /squad/v1/squads/{slug}` (`salvar-fases-v3.ts`: `salvarSobreV3`, `salvarMesaV3`, fases, `salvarEntregavelV3`, `salvarSquadDaTelaV3`). Sobre publicada, o `PUT` cria vN+1 publicada (A-4).
> - publicar: `POST /squad/studio/squads/{slug}/publish` (publica o rascunho mais recente; sem rascunho → 409). Salvar rascunho de um squad ativo chama antes `POST …/unpublish`.
> - arquivo: `DELETE /squad/v1/squads/{slug}`, `POST …/restore`, `DELETE …/purge`, `GET /squad/v1/squads/archived`. Excluir = arquivar e depois purgar.
> - não usadas pela tela: `PUT /squad/studio/squads/{slug}` (`salvarSquad`, AD-15/16), função em `lib/studio-api.ts` sem importador, e `POST …/suggest-experts` (AD-22), sem função no front desde 02/11: o elenco vai se completar pelo `propose` (AD-49, 🎯).
>
> **🎯 Alvo × hoje**: o front desta branch é o da Flint; o motor é o da develop, que já tem a estante, o criar, a gravação por bloco, Salvar squad/Salvar rascunho, publish/unpublish e a rota `suggest-experts`. A tela já tem `RoteiroDeChatSection` no bloco 5, o `ProporDoMotorProvider` montado pela `AuthoringBoundary`, o recorte do template na proposta (`aplicar-proposta.ts`) e a correção do rascunho atual no `PlanContent` (`rascunhoRef`). São 🎯 no motor: as rotas do roteiro (AD-39/40, nota 41), a rota `/squad/studio/propose` (AD-42, nota 44) e as guardas da estrutura (AD-37, nota 40).
>
> **Escopo**: o front manda `x-customer-id` quando há cliente escolhido; as escritas de squad usam o acervo compartilhado (AD-8, A-6).
>
> **Armadilhas**: a revisão do front lê o processo local (inclui `min_count`/`max_count` que a v4 descarta); o front nunca deixa assento vago (`assentos-vagos.ts`), embora o banco aceite no rascunho (D-9).
