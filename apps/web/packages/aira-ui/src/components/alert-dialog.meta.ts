import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Alert Dialog",
    tags: ["overlay", "modal", "confirm", "destructive", "dialog"],
    description: "Confirmation dialog that interrupts the user and requires an explicit response",
    radix: "@radix-ui/react-alert-dialog",
    pattern: "mixed",
    exports: ["AlertDialog", "AlertDialogPortal", "AlertDialogOverlay", "AlertDialogTrigger", "AlertDialogContent", "AlertDialogHeader", "AlertDialogFooter", "AlertDialogTitle", "AlertDialogDescription", "AlertDialogAction", "AlertDialogCancel"],
    props: [
      { name: "open / onOpenChange", type: "boolean / fn", description: "Controlled open state (uncontrolled if omitted)." },
      { name: "defaultOpen", type: "boolean", default: "false", description: "Uncontrolled initial state." },
    ],
    accessibility: [
      "Radix aplica role='alertdialog' (mais forte que dialog) — leitor anuncia 'alert dialog' obrigando atenção.",
      "Não fecha ao clicar fora ou pressionar ESC — usuário DEVE escolher Cancel ou Action.",
      "AlertDialogTitle e AlertDialogDescription são REQUIRED para a11y.",
      "Foco vai automaticamente para o Cancel button por padrão (mais seguro).",
      "Foco volta ao trigger ao fechar.",
    ],
    dos: [
      "Use para confirmações de ações DESTRUTIVAS irreversíveis (delete, drop, revoke key).",
      "AlertDialogAction com variant='destructive'; AlertDialogCancel com variant='outline'.",
      "Sempre forneça description explicando consequência ('This will permanently delete...').",
      "Nomeie a Action explicitamente ('Delete account', não apenas 'Continue').",
    ],
    donts: [
      "Não use AlertDialog para confirmação trivial (salvar mudanças sem perda) — Dialog ou inline OK.",
      "Não permita fechar por ESC — viola padrão de alert dialog (Radix já bloqueia).",
      "Não coloque Action button à esquerda — convenção é Cancel left, Action right (Aira: confirm sempre à direita).",
      "Não use para info-only (sem ação) — use Alert ou Toast (sonner).",
    ],
};

export default meta;
