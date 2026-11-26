import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Sonner",
    tags: ["notification", "toast", "feedback", "sonner"],
    description: "Toast notification system powered by Sonner with theme and position support",
    pattern: "function",
    exports: ["Toaster"],
    props: [
      { name: "position", type: '"top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right"', default: '"bottom-right"', description: "Where toasts appear on screen" },
      { name: "richColors", type: "boolean", default: "false", description: "Enables colored success/error/warning toasts" },
      { name: "expand", type: "boolean", default: "false", description: "Expande toasts on hover (mostra todos)." },
      { name: "duration", type: "number", default: "4000", description: "Duração default (ms) antes de auto-dismiss." },
    ],
    accessibility: [
      "Sonner aplica role='status' (info) ou role='alert' (error) no toast — anunciado.",
      "Toast pode ser dispensado via swipe (mobile) ou X button.",
      "Foco NÃO é roubado — usuário continua interagindo com o app.",
      "@media (prefers-reduced-motion) reduz animação de entrada.",
    ],
    dos: [
      "Use para feedback efêmero de ações (Saved, Copied, Sent).",
      "Use toast.error para falhas; toast.success para confirmações; toast() para info.",
      "Para confirmações destrutivas, use AlertDialog em vez de toast (irrecuperável).",
      "Posicione no canto que NÃO bloqueia ações principais (bottom-right é seguro).",
    ],
    donts: [
      "Não use Sonner para mensagens persistentes/críticas — usa Alert inline.",
      "Não dispare múltiplos toasts em cascata — agrupe ou mostre uma summary.",
      "Não force duration muito curto (<2s) — leitor não tem tempo de processar.",
    ],
};

export default meta;
