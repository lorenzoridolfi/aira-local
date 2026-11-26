// Re-export do Tooltip do DS pra que os componentes do shadcn registry
// (ex.: minimal-tiptap) usem a mesma instância de Radix Tooltip que o
// resto do produto. Evita "Tooltip must be used within TooltipProvider"
// quando dois Radix coexistem no bundle.
export {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  TooltipProvider,
} from "@aira/ui/components/tooltip";
