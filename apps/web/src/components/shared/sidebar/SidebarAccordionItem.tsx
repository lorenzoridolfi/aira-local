/**
 * SidebarAccordionItem — re-export do pattern oficial em @aira/ui.
 *
 * A definição local foi promovida a `@aira/ui/patterns/sidebar-accordion`
 * (mesma API, mesmo visual, herda variants do Accordion base).
 *
 * Mantemos este re-export para preservar os caminhos `@/components/shared/...`
 * dos consumidores existentes — quando todos migrarem para importar direto do
 * pattern, este arquivo pode ser deletado.
 */
export {
  SidebarAccordionItem,
  type SidebarAccordionItemProps,
} from "@aira/ui/patterns/sidebar-accordion";
