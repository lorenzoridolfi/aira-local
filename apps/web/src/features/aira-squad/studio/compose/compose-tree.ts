/**
 * O vocabulário de NÓS do rascunho — o endereço que o "Ir para o campo"
 * (`lib/field-anchor.ts`), o sumário do plano (`plan/plan-nav.ts`) e as
 * âncoras do Code (`lib/corpus-files.ts`) compartilham.
 *
 * Era a árvore do compor (tela 3, "árvore, não canvas"), derivada de
 * manifesto + receita e desenhada na lateral da aba Code. Em 2026-09-11 o
 * Code virou a segunda vista do Workflows e o sumário do plano passou a ser
 * a navegação das duas vistas; a árvore de arquivos saiu, e com ela o
 * `buildComposeTree` e o `ComposeTree`. Ficou o que os outros módulos leem:
 * o id.
 */

/** Id de nó — vocabulário compartilhado com `field-anchor.ts`. Os dois
    `decision:*` saíram junto com o `DecisionsPanel`, que era o único a
    produzi-los. */
export type ComposeNodeId =
  | "group:def"
  | "def:identity"
  | "def:context"
  | "def:posture"
  | "group:cast"
  | `cast:${string}`
  | "group:process"
  | `phase:${string}`
  | "group:result"
  | "result:gate"
  | "result:deliverable"
  | "result:limits";
