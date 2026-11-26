import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Dialog",
    tags: ["overlay", "modal", "popup"],
    description: "Modal dialog with overlay, header, footer, title, description",
    cssClasses: [".aira-dialog-overlay", ".aira-dialog-content", ".aira-dialog-header", ".aira-dialog-footer", ".aira-dialog-title", ".aira-dialog-description"],
    radix: "@radix-ui/react-dialog",
    pattern: "forwardRef",
    exports: ["Dialog", "DialogClose", "DialogContent", "DialogDescription", "DialogFooter", "DialogHeader", "DialogOverlay", "DialogPortal", "DialogTitle", "DialogTrigger"],
    props: [],
    examples: [
      {
        tab: "All Variants",
        code: `<Dialog>\n  <DialogTrigger asChild>\n    <Button variant="outline">Open Dialog</Button>\n  </DialogTrigger>\n  <DialogContent>\n    <DialogHeader>\n      <DialogTitle>Dialog Title</DialogTitle>\n      <DialogDescription>Dialog description text.</DialogDescription>\n    </DialogHeader>\n    <DialogFooter>\n      <Button>Confirm</Button>\n    </DialogFooter>\n  </DialogContent>\n</Dialog>`,
      },
    ],
    accessibility: [
      "Radix aplica role='dialog' + aria-modal='true' + focus trap automático.",
      "DialogTitle é obrigatório para a11y — Radix loga warning se ausente. Use VisuallyHidden se o título não deve aparecer.",
      "ESC fecha; click no overlay fecha (configurável); foco volta ao trigger ao fechar.",
      "DialogDescription liga via aria-describedby — leitor anuncia título+descrição ao abrir.",
      "Bloqueia scroll do body enquanto aberto; restaura ao fechar.",
    ],
    dos: [
      "Use para fluxos curtos que interrompem a tarefa principal (confirm, quick edit, info crítica).",
      "Sempre forneça DialogTitle e DialogDescription — mesmo simples ('Confirmar exclusão').",
      "Use DialogFooter para CTAs; coloque a ação primária à direita (convenção Aira: cancel left, confirm right).",
      "Para destruição, prefira AlertDialog em vez de Dialog — força confirmação explícita.",
    ],
    donts: [
      "Não use Dialog para flows longos (multi-step form, onboarding) — vire Sheet ou página.",
      "Não aninhe Dialog dentro de Dialog — comportamento de focus trap fica imprevisível.",
      "Não impeça fechar por ESC sem motivo forte (segurança, evitar perda de dados crítica) — viola expectativa do usuário.",
      "Não force max-w-* gigante (max-w-7xl) — Dialog é para foco; se precisa muito espaço, use Sheet ou rota.",
    ],
};

export default meta;
