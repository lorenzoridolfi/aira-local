/**
 * Medidas das telas de catálogo que não são do card. O card, a grade e o
 * fantasma de criar moram no DS (`@aira/ui/components/catalog-card`) desde
 * 15/09: até 13/09 Métodos, entregável, dossiês e sessões mediam e desenhavam
 * o card cada um de um jeito, e o mesmo objeto mudava de largura, de canto e
 * de hover ao trocar de aba (usuário).
 */

/**
 * A largura máxima da ficha aberta à direita da coluna de nomes: a do agente
 * (`AgentCard variant="detail"`) e a do squad (`SquadExplorerBody`). Ela subia
 * até 1200px e a descrição corria a tela inteira (usuário, 14/09).
 *
 * 896px deixam ~670px de texto ao lado da ilustração do agente, com os métodos
 * em três colunas, e quatro cards na mesa do squad. No diálogo da biblioteca a
 * ficha já é mais estreita que isso, então lá nada muda.
 *
 * `mx-auto` centraliza a ficha no painel: encostada à esquerda, a sobra de
 * uma tela larga ficava toda de um lado só.
 */
export const DETAIL_MAX_WIDTH = "mx-auto max-w-4xl";

/**
 * A moldura da ficha aberta: o cartão que separa o conteúdo do fundo da tela.
 * Era só do agente (`AgentDetailCard`), e a do squad (`SquadExplorerBody`)
 * corria solta sobre o fundo — o conteúdo media o mesmo, mas não parecia a
 * mesma peça (usuário, 21/09).
 *
 * Só a moldura: o `flex` e o `gap` ficam com quem a usa, porque a do agente é
 * uma linha (ilustração ao lado do texto) e a do squad é uma coluna.
 */
export const DETAIL_FRAME = "rounded-2xl border border-border/50 bg-card p-6";
