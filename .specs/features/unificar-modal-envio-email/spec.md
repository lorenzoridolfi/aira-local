# Unificar o modal de envio por email

**Status:** Especificada
**Criada em:** 2026-08-21
**Escopo:** Medium (front apenas — o backend já atende os dois casos)
**Depende de:** [lead-enviar-por-email](../lead-enviar-por-email/spec.md)

## Problema

Duas telas abrem um modal de "enviar por email" e cada uma usa um componente próprio:

| | `/canvas/:id/entregavel` | `/quali/:id/research` |
|---|---|---|
| Componente | `features/aira-squad/components/TotemShareModal.tsx` | `features/research/components/SendByEmailModal.tsx` |
| Primitiva | `Dialog` do DS (cru) | `ResponsiveDialog` (Dialog em md+, Drawer em mobile) |
| Campos | Email | Nome + Email |
| Validação | `isEmail` de `@/lib/email` | regex local (duplica `isEmail`) |
| Visual | totem: `text-2xl`, input `h-16`, alvos de 44px | padrão do produto, `max-w-[400px]` |
| Destino | callback `onSend` — envio simulado, sem backend | `POST /app/leads` |

Além da duplicação de componente, o `SendByEmailModal` reintroduziu uma regex de email
que o `@/lib/email` existe justamente para eliminar (o cabeçalho do arquivo cita ReDoS /
S5852 nos padrões antigos espalhados pela UI).

## Objetivo

Um único componente de envio por email, usado pelas duas telas.

## Decisões (confirmadas com o usuário em 21/08)

| # | Decisão | Alternativa descartada |
|---|---------|------------------------|
| D1 | **Um componente só, sem variante.** As duas telas usam o mesmo visual. `TotemShareModal.tsx` é deletado. **Revisado em 21/08:** a primeira execução manteve `size="totem"` no canvas, e o pedido foi reafirmado — a prop `size` saiu por completo, junto com a fonte grande e os alvos de 44px do totem. | Manter a variante de totem |
| D2 | **Nome nos dois** — o formulário fica idêntico. O canvas ganha o campo Nome. | Nome opcional por prop |
| D3 | O canvas passa a **gravar lead** com `sourceType: "ai-squad-session"` e o id da sessão do squad. | Manter o envio simulado |

### Decisões técnicas derivadas

- **D4 — O componente vive em `src/components/shared/SendByEmailModal.tsx`** e o client
  em `src/lib/leads-api.ts`. Dois consumidores em features diferentes: não pode morar
  dentro de `features/research/`.
- **D5 — A validação passa a ser `isEmail` de `@/lib/email` nos dois casos**, e o modal
  perde a regex local. O backend mantém a sua (é outra fronteira, sem acesso ao módulo
  do front).
- **D6 — Validação por erro inline no submit, não por botão desabilitado.** Ao unificar
  era preciso escolher um dos dois comportamentos; fica o do totem, que é o que explica
  ao usuário o que está errado em vez de só travar o botão. Isso **muda** o comportamento
  atual da tela de research.
- **D7 — O `onSend` do canvas some.** Como o modal grava o lead de verdade, o mock de
  latência (`handleShareByEmail` no `CanvasView`) e a prop `onShareByEmail` do
  `CanvasHeader` deixam de ter função e saem junto.

## Requisitos

- **RF-01** — Existe um único componente de envio por email, consumido por
  `ResearchHeaderActions` e `CanvasHeader`.
- **RF-02** — O componente usa `ResponsiveDialog` (Drawer em mobile) nas duas telas.
- **RF-03** — Campos Nome e Email nas duas telas, com os mesmos rótulos.
- **RF-04** — O visual é único: nenhuma prop de tamanho. O canvas renderiza exatamente
  o mesmo modal da tela de research (mesmo `max-w`, mesma tipografia, mesmos botões).
- **RF-05** — Submeter com nome vazio ou email inválido (`isEmail`) mostra erro inline e
  não chama a API.
- **RF-06** — Sucesso: fecha, limpa os campos e mostra toast de sucesso. Falha: mantém o
  modal aberto, campos preenchidos, e mostra toast de erro genérico.
- **RF-07** — O texto de descrição do modal é parametrizável (`description`), porque as
  duas telas falam de objetos diferentes (a pesquisa × o entregável).
- **RF-08** — Sem `sessionId` o botão que abre o modal fica desabilitado, nas duas telas.
- **RF-09** — O canvas envia `sourceType: "ai-squad-session"` e o id da sessão da rota;
  o research segue com `quali-research` e o `entrevistaId`.
- **RF-10** — `TotemShareModal.tsx` e seu teste são removidos; nenhuma referência resta.

## Fora de escopo

- Qualquer mudança no backend — `POST /app/leads` já aceita `ai-squad-session` (RB-02 da
  spec anterior).
- Envio real do email (segue valendo D2 da spec anterior: só grava o lead).
- Promover o `ResponsiveDialog` para o DS `@aira/ui` (o próprio arquivo sugere isso para
  "rodada dedicada").

## Critérios de aceite

- **CA-01** — `grep -rn "TotemShareModal" apps/web/src` não retorna nada.
- **CA-02** — Os dois consumidores importam de `@/components/shared/SendByEmailModal` e
  o componente não expõe prop de tamanho.
  Prova: `grep -n "size" SendByEmailModal.tsx` não encontra prop de variante.
- **CA-03** — Submeter com email inválido mostra erro inline e não chama `criarLead`.
  Prova: `SendByEmailModal.test.tsx` → `mostra erro inline e não chama a API`.
- **CA-04** — O canvas grava lead com `sourceType: "ai-squad-session"` e o id da rota.
  Prova: `CanvasHeader.test.tsx` → `compartilhar abre o modal com a sessão da rota, como lead do AI Squad`.
- **CA-05** — A suíte de `features/research` e a de `features/aira-squad` seguem verdes.


## Resultado da execução (21/08)

**Arquivos:**
- Criado `apps/web/src/components/shared/SendByEmailModal.tsx` (+ teste, 12 casos).
- `apps/web/src/features/research/services/leads-api.ts` → `apps/web/src/lib/leads-api.ts` (+ teste).
- Deletados `features/research/components/SendByEmailModal.tsx` e
  `features/aira-squad/components/TotemShareModal.tsx`, com seus testes.
- `CanvasHeader.tsx`: perdeu `onShareByEmail`, ganhou `sessionId`; `CanvasView.tsx`:
  perdeu `handleShareByEmail`, passa `routeSessionId ?? selfCreatedId`.
- Testes atualizados: `CanvasHeader.test.tsx`, `CanvasView.test.tsx`,
  `ResearchHeaderActions.test.tsx`.

| Gate | Resultado |
|---|---|
| `pnpm typecheck` | **0 erros** |
| `pnpm test` (suíte completa) | **267 de 268 arquivos verdes / 3156 de 3158 testes.** As 2 falhas são `SquadSessionCard.test.tsx`, pré-existentes e sem relação (falham isoladas, não importam nada desta feature). |

**Não executado:** verificação manual nas duas telas — exige api-app + gateway + RDS no
ar com a migration de `leads` aplicada.


## Revisão de 21/08 — variante de totem removida

A primeira execução entregou D1 na forma "um componente com `size=totem`". Na tela, os
dois modais seguiam com aparências diferentes (fonte 2xl e input `h-16` no canvas), e o
pedido foi reafirmado: o entregável deve usar **o mesmo modal** de `/research`.

Removido: a prop `size`, o tipo `SendByEmailSize`, todas as classes condicionais e o
import de `cn` (que ficou sem uso). O `description` continua parametrizável — é conteúdo,
não forma: o canvas fala do entregável e o research, da pesquisa.

**O que se perdeu junto:** os alvos de toque de 44px+ e a fonte grande que o totem da
feira usava. Se aquele cenário voltar, a variante precisa ser reintroduzida
deliberadamente — não é regressão acidental.

| Gate | Resultado |
|---|---|
| `pnpm typecheck` | **0 erros** |
| `pnpm test` (completo) | **267 de 268 arquivos / 3154 de 3156 testes.** As 2 falhas seguem sendo `SquadSessionCard.test.tsx`, pré-existentes e sem relação. |
