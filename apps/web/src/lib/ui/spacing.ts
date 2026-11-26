/**
 * Tailwind classes compartilhadas para clearance de CTAs flutuantes
 * em mobile. Use no contêiner de scroll/conteúdo da página pra que o
 * último item não fique escondido pelo botão fixo na base.
 *
 * `pb-24 md:pb-20`:
 *   - mobile (<md): 96px
 *     = padding container (p-4 = 16) + altura do button (~36)
 *     + buffer (~28 entre fim do conteúdo e topo do gradiente da bar)
 *   - md+: 80px (sem CTA flutuante; só padding visual padrão)
 *
 * Usado por: UsersView ("Concluir"), QualiFormsView ("Iniciar pesquisa").
 */
export const MOBILE_CTA_CLEARANCE = "pb-24 md:pb-20";
