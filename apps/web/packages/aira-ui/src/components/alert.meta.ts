import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Alert",
    tags: ["feedback", "message", "notification", "cva"],
    description: "Alert banners — default, destructive, success, warning, info",
    cssClasses: [".aira-alert", ".aira-alert-destructive", ".aira-alert-success", ".aira-alert-warning", ".aira-alert-info"],
    pattern: "function",
    exports: ["Alert", "AlertTitle", "AlertDescription"],
    props: [
      { name: "variant", type: '"default" | "destructive" | "error" | "success" | "warning" | "info"', default: '"default"', description: "Visual style and semantic meaning" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<Alert><AlertTitle>Default</AlertTitle><AlertDescription>Info message.</AlertDescription></Alert>\n<Alert variant="success"><AlertTitle>Success</AlertTitle><AlertDescription>Operation completed.</AlertDescription></Alert>\n<Alert variant="warning"><AlertTitle>Warning</AlertTitle><AlertDescription>Be careful.</AlertDescription></Alert>\n<Alert variant="destructive"><AlertTitle>Error</AlertTitle><AlertDescription>Something failed.</AlertDescription></Alert>`,
      },
    ],
    accessibility: [
      "Renderiza role='alert' nativamente — leitores anunciam imediatamente quando inserido no DOM.",
      "Para mensagens NÃO urgentes (info, success), considere role='status' (aria-live='polite') via override do componente.",
      "Cor diferencia variant mas não é o único sinal — AlertTitle texto deve dizer o que é (Erro/Sucesso/Aviso).",
      "Contraste de cada variant auditado em ambos os temas (text-* + bg-*/5 + border-*/20 light, *10 + */30 dark).",
    ],
    dos: [
      "Use para feedback persistente após ação (form submit, save success, validation errors agrupados).",
      "Combine com ícone à esquerda quando reforça hierarquia (CheckCircle/AlertTriangle/XCircle/Info).",
      "Mantenha texto curto e específico — se for explicação longa, use Dialog ou link 'Saiba mais'.",
      "Para notificações temporais (toast), use Sonner (sonner) em vez de Alert.",
    ],
    donts: [
      "Não substitua Alert por <div> com cor — perde role='alert' e a11y de status.",
      "Não use destructive para warning — destructive é destruição/erro irreversível.",
      "Não empilhe 3+ Alerts no topo da página — sobrecarga cognitiva. Agrupe ou priorize.",
      "Não combine Alert variant='success' com onClose=undefined em tela de listagem — usuário não consegue dispensar.",
    ],
};

export default meta;
