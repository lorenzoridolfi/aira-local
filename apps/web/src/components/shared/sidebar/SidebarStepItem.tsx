import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@aira/ui/components/collapsible";
import { cn } from "@/lib/utils";

/**
 * `disabled` é etapa que ainda não se pode abrir (wizard: a anterior não
 * terminou) — não clicável. `pending` é o oposto útil: a etapa existe e se
 * navega para ela, mas ainda não foi respondida. Serve a trilhas que não são
 * wizard (o sumário do plano do compor), onde toda etapa é visitável e o que
 * varia é se já tem resposta.
 */
export type SidebarStepItemState = "disabled" | "pending" | "active" | "completed";

/**
 * As medidas da trilha e a cor dela, num lugar só. O item aplica no próprio
 * grid; quem desenha trilho FORA do item — o galho do `PlanOutline`, que
 * emenda a conectora entre um nível e outro — aplica no seu, e assim as duas
 * pontas não podem divergir.
 *
 * `--step-row` é a altura da linha do rótulo, `--step-dot` o diâmetro do
 * círculo e `--step-line` a espessura da conectora, que é a mesma do traço do
 * círculo: são o mesmo desenho, e 1px contra 2px lia como duas peças. Todo o
 * resto — a coluna do grid, o trecho acima do círculo, o recuo do galho —
 * deriva dessas três.
 *
 * ⚠ `--step-track` é Indigo-300 e NÃO é token do DS. O degrau não existe no
 * pacote: a família tem o 100 em `border`, o 500 em `accent` e o 900 em
 * `accent-foreground`, e o meio-termo que a trilha pede está entre eles.
 * Decisão do usuário em 2026-09-10, com a alternativa (abrir um token novo)
 * na mesa: a cor fica aqui em vez de entrar no pacote. Por isso ela mora numa
 * VARIÁVEL e não solta em cada `className` — no dia em que o DS ganhar o 300,
 * é esta linha que vira `var(--track)`, e nada mais muda. Não copie o `oklch`
 * para outro arquivo; importe daqui.
 */
export const STEP_TRAIL_VARS =
  "[--step-row:1.75rem] [--step-dot:0.75rem] [--step-line:2px] [--step-track:color-mix(in_oklab,var(--border)_80%,transparent)]";

/** O que o leitor de tela ouve depois do rótulo. `active` não entra aqui:
    quem o anuncia é `aria-current`. */
const ESTADO_FALADO: Partial<Record<SidebarStepItemState, string>> = {
  completed: "concluída",
  pending: "pendente",
  disabled: "indisponível",
};

interface SidebarStepItemProps {
  label: string;
  state: SidebarStepItemState;
  summary?: ReactNode;
  onEdit?: () => void;
  /** Primeira etapa: a conectora não sobe acima do círculo. */
  isFirst?: boolean;
  /** Última etapa: a conectora não desce abaixo do círculo. */
  isLast?: boolean;
  /** Resumo aberto — controlado pelo pai (accordion exclusivo, persistência).
      Ausente = estado interno, fechado por padrão: nada aparece sem pedir. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function SidebarStepItem({
  label,
  state,
  summary,
  onEdit,
  isFirst = false,
  isLast = false,
  open,
  onOpenChange,
}: SidebarStepItemProps) {
  const [abertoInterno, setAbertoInterno] = useState(false);
  const controlado = open !== undefined;
  const aberto = controlado ? open : abertoInterno;
  const mudarAberto = (proximo: boolean) => {
    if (!controlado) setAbertoInterno(proximo);
    onOpenChange?.(proximo);
  };

  const canExpand = !!summary;
  const canEdit = state !== "disabled" && !!onEdit;
  const atual = state === "active";

  const rotulo = (
    <>
      <span className="truncate">{label}</span>
      {/* Vírgula, não espaço: no cálculo do nome acessível os inlines se
          concatenam sem separador e o espaço inicial é aparado — "Mesaconcluída".
          A vírgula sobrevive e ainda dá a pausa certa: "Mesa, concluída". */}
      {ESTADO_FALADO[state] && <span className="sr-only">, {ESTADO_FALADO[state]}</span>}
    </>
  );
  const classeDoRotulo =
    "flex-1 min-w-0 h-full flex items-center px-2 text-caption text-left outline-none";
  const classeClicavel = "hover:bg-accent/10 cursor-pointer transition-colors";

  return (
    /* As medidas e a cor saem do `STEP_TRAIL_VARS` — ver a docstring dele. */
    <div
      className={cn(
        "group/step grid grid-cols-[var(--step-dot)_1fr] gap-2.5",
        STEP_TRAIL_VARS,
      )}
    >
      {/* A coluna da trilha: [trecho acima] [círculo] [trecho abaixo]. A
          conectora não cruza o círculo — são dois segmentos que encostam
          nele —, então ela funciona sobre qualquer fundo, e o círculo não
          precisa de fundo próprio para esconder uma linha por trás. O trecho
          de cima existe SEMPRE, com ou sem cor: é o que centra o círculo na
          linha do rótulo. */}
      <div className="flex flex-col items-center" aria-hidden="true">
        <div
          className={cn(
            "w-(--step-line) shrink-0 h-[calc((var(--step-row)-var(--step-dot))/2)]",
            !isFirst && "bg-(--step-track)",
          )}
        />
        <div
          className={cn(
            "size-(--step-dot) shrink-0 rounded-full border-(length:--step-line) transition-colors",
            /* Como o grafo do Git no VS Code: anel grosso e oco, e cheio
               quando terminou.

                 atual       anel de `accent` (Indigo-500), oco — o degrau
                             mais forte da família é o que puxa o olho, e oco
                             diz "a leitura está AQUI", não "isto terminou".
                 concluída   disco cheio de `--step-track` (Indigo-300).
                 pendente    anel de `--step-track`, oco.

               A trilha inteira é uma cor só — a mesma da conectora —, e o que
               distingue os três é FORMA: cheio contra oco, e o degrau mais
               forte no aceso. Duas passagens antes desta erraram por mexer na
               cor em vez da forma: `accent-foreground/40` (alpha de um índigo
               escuro dá um lilás que não existe na paleta) e
               `muted-foreground` (cinza, que tirava a trilha da família).

               **Sem transparência em lugar nenhum** (usuário, 2026-09-10):
               cor é o valor que a variável tem, nunca uma porcentagem dela.

               `border-transparent` no cheio: borda e fundo se sobrepõem na
               área do traço, e declarar a mesma cor nos dois desenharia um
               anel mais escuro em volta do disco.

               Era um `Check` dentro do círculo até 2026-09-10. O check lia
               como veredito ("aprovado") num sumário onde `completed` só quer
               dizer "já tem resposta", e em 12px o ícone virava borrão. */
            state === "completed"
              ? "border-transparent bg-(--step-track)"
              : atual
                ? "border-accent"
                : "border-(--step-track)",
          )}
        />
        {!isLast && <div className="w-(--step-line) flex-1 bg-(--step-track)" />}
      </div>

      {/* Content column */}
      <div className={cn("min-w-0", !isLast && "pb-2")}>
        <Collapsible open={aberto} onOpenChange={mudarAberto}>
          <div
            className={cn(
              "h-(--step-row) w-full flex items-center rounded-md overflow-hidden",
              // Active: alinhado com Tabs variant="text" (text-accent-foreground
              // + font-medium, sem bg). Ver tabs.tsx:103.
              atual && "text-accent-foreground font-medium",
              (state === "completed" || state === "pending") && "text-foreground",
              state === "disabled" && "cursor-not-allowed pointer-events-none opacity-50",
            )}
          >
            {canEdit ? (
              /* Editar e expandir são ações distintas: o rótulo edita, o
                 chevron abre o resumo. */
              <button
                type="button"
                onClick={onEdit}
                aria-current={atual ? "step" : undefined}
                className={cn(classeDoRotulo, classeClicavel)}
              >
                {rotulo}
              </button>
            ) : canExpand ? (
              /* Sem edição, a única ação da linha é abrir o resumo — e o
                 rótulo inteiro é o gatilho, não só o chevron. `aria-expanded`
                 vem do Radix. */
              <CollapsibleTrigger
                aria-current={atual ? "step" : undefined}
                className={cn(classeDoRotulo, classeClicavel, "group/trigger")}
              >
                {rotulo}
                <ChevronDown className="ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]/trigger:rotate-180" />
              </CollapsibleTrigger>
            ) : (
              <div
                aria-current={atual ? "step" : undefined}
                className={cn(classeDoRotulo, state === "disabled" && "text-muted-foreground")}
              >
                {rotulo}
              </div>
            )}
            {canEdit && canExpand && (
              /* Nome fixo: o estado aberto/fechado é o `aria-expanded` que o
                 Radix já põe no botão — repeti-lo no nome seria dizer duas
                 vezes a mesma coisa. */
              <CollapsibleTrigger
                aria-label="Detalhes"
                className={cn(
                  "group/trigger h-full flex items-center justify-center px-2 outline-none",
                  classeClicavel,
                )}
              >
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]/trigger:rotate-180" />
              </CollapsibleTrigger>
            )}
          </div>
          {canExpand && (
            <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down">
              <div className="px-2 pt-1 pb-1 text-caption text-muted-foreground leading-relaxed">
                {summary}
              </div>
            </CollapsibleContent>
          )}
        </Collapsible>
      </div>
    </div>
  );
}
