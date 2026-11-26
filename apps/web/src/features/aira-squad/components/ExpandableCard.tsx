/**
 * ExpandableCard — card colapsável genérico (sem acoplamento de domínio).
 *
 * Diferente de um Accordion clássico (que esconde o conteúdo inteiro quando
 * fechado), este card mantém um preview sempre visível e expande pro conteúdo
 * completo ao interagir (clique / Enter / Espaço). O corpo é um render-prop que
 * recebe `open` — assim o consumidor decide o que truncar no estado fechado
 * (ex.: `line-clamp-2` em cada item).
 *
 * No canto superior direito, uma badge com `count`: no hover (ou aberto) ela vira
 * um chevron, comunicando a afordância de expandir. Tudo via tokens do DS.
 *
 * Reaproveitável — candidato a promoção pro @aira/ui (com meta/preview) se virar
 * padrão recorrente.
 */

import { createContext, useContext, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useReadoutPrint } from "./readout-print-context";

/** Marcador que abre o header (ícone lucide, bolinha de categoria, número de
    ranking). O nome escolhe o RECUO do corpo — ver `INDENT`. */
export type ExpandableCardMarker = "icon" | "dot" | "number";

/* Recuo do corpo por marcador: o corpo alinha pela ESQUERDA DO TÍTULO, não do
   marcador. O gap dos headers do readout é gap-2 (8px), então o recuo é
   largura-do-marcador + 8:
     icon   → lucide size-4 (16) + 8 = 24 = pl-6  (mesma régua de Section/Panel)
     dot    → CatDot size-5 (20) + 8 = 28 = pl-7
     number → rank   w-6    (24) + 8 = 32 = pl-8
   O número entra na régua como qualquer outro marcador: ocupa uma COLUNA de
   largura fixa (w-6, que comporta dois dígitos em text-xl tabular-nums) e o
   texto — título e corpo — corre na coluna ao lado. Sem largura fixa o recuo
   mudaria com a quantidade de dígitos e o card 10 sairia da régua do card 9.
   Header sem marcador não passa `marker` e o corpo não recua. Cards com avatar
   (IdeaCard) resolvem o alinhamento por dentro, com uma coluna-espaçador em cada
   item — não passam por aqui. */
const INDENT: Record<ExpandableCardMarker, string> = {
  icon: "pl-6",
  dot: "pl-7",
  number: "pl-8",
};

/* Pilha de accordions homogêneos: em vez de N caixas empilhadas (N bordas, N
   raios, N sombras de padding), UMA lista separada por filete. Menos ruído e a
   leitura de que são facetas da MESMA seção, não seis objetos soltos.
   Por contexto, e não por prop, de propósito: o filete é do container e a
   ausência de borda é do item — se fossem dois ajustes manuais, um card fora da
   lista (ou uma lista com card dentro) sairia com borda dupla ou sem nenhuma.
   Só vale para PILHA vertical; em grid (riscos, avançar/descartar) o filete não
   tem o que separar e o card continua sendo a forma certa. */
const AccordionListContext = createContext(false);

/** Recuo lateral das linhas de um `AccordionList`. Sem ele o texto encosta na
 *  borda da seção e a lista parece cortada. Exportado porque blocos VIZINHOS
 *  que não são accordion (o roster de experts, por exemplo) precisam da mesma
 *  medida — senão a coluna de texto quebra no meio da seção. O filete continua
 *  sangrando de ponta a ponta: é ele que amarra a lista. */
export const ACCORDION_LIST_INSET = "px-4";

/** O bloco está dentro de um `AccordionList`? É o que deixa uma seção de lista
    escolher entre a forma solta e a linha de accordion (`SecaoDeItens`). */
export function useInAccordionList(): boolean {
  return useContext(AccordionListContext);
}

export function AccordionList({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <AccordionListContext.Provider value={true}>
      <div className={cn("flex flex-col divide-y divide-border/60", className)}>{children}</div>
    </AccordionListContext.Provider>
  );
}

/** Tom do card. `positive` marca o lado recomendado de um par de decisão
    (avançar × descartar) — a cor é informação, não decoração, então mora aqui e
    não numa string de classe repetida em cada call site. Repouso E hover no
    mesmo tom: sem isso o hover cai no cinza do default e o card verde pisca. */
export type ExpandableCardTone = "default" | "positive";

const TONE: Record<ExpandableCardTone, string> = {
  default: "border-border/60 hover:border-border hover:bg-muted/30",
  positive:
    "border-emerald-600/25 bg-emerald-500/5 hover:border-emerald-600/40 hover:bg-emerald-500/10",
};

interface ExpandableCardProps {
  /** Conteúdo do cabeçalho à esquerda (ex.: avatar + título). */
  header: ReactNode;
  /** Corpo expansível. Recebe `open` para decidir o truncate no fechado. */
  children: (open: boolean) => ReactNode;
  /** Número na badge do canto superior direito; vira chevron no hover/aberto.
   *  Omitido → mostra só o chevron. */
  count?: number;
  defaultOpen?: boolean;
  className?: string;
  /** Marcador do `header`, quando ele é marcador + gap + título. O card não tem
   *  como inferir (o header é um ReactNode opaco) — quem o monta é que sabe.
   *  Omitido → corpo sem recuo. */
  marker?: ExpandableCardMarker;
  /** Ver `TONE`. Omitido → neutro. */
  tone?: ExpandableCardTone;
}

export function ExpandableCard({
  header,
  children,
  count,
  defaultOpen = false,
  className,
  marker,
  tone = "default",
}: ExpandableCardProps) {
  // No modo print (PDF A4) não há interação: o conteúdo completo vale sempre.
  const print = useReadoutPrint();
  const inList = useContext(AccordionListContext);
  const [openState, setOpen] = useState(defaultOpen);
  const open = print || openState;
  const hasCount = typeof count === "number";

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpen((v) => !v);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={open}
      onClick={() => setOpen((v) => !v)}
      onKeyDown={onKeyDown}
      className={cn(
        "group flex cursor-pointer flex-col gap-3 text-left transition-colors",
        /* Numa lista o filete do container já separa: o item não repete borda
           nem raio, e o `tone` não se aplica (tom é forma de CARD). */
        inList
          ? cn("py-4 hover:bg-muted/20", ACCORDION_LIST_INSET)
          : cn("rounded-xl border p-5", TONE[tone]),
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">{header}</div>
        {/* No print (PDF) o card já sai aberto e não há o que clicar: o botão do
            chevron/contador não aparece. */}
        {!print && (
          /* Com `count`, o círculo é a BADGE do número e o fundo é dela. Sem
            `count` ele é só o alvo do chevron, e o cinza em repouso virava um
            segundo elemento disputando atenção com o título — volta no
            hover/aberto, onde é afordância. */
        <span
          className={cn(
            "relative flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium text-muted-foreground transition-colors",
            hasCount || open ? "bg-muted" : "group-hover:bg-muted",
          )}
        >
          {hasCount && (
            <span
              className={cn(
                "transition-opacity duration-150",
                open ? "opacity-0" : "group-hover:opacity-0",
              )}
            >
              {count}
            </span>
          )}
          <ChevronDown
            className={cn(
              "absolute size-3.5 transition-all duration-200",
              open && "rotate-180",
              hasCount
                ? cn("opacity-0 group-hover:opacity-100", open && "opacity-100")
                : "opacity-100",
            )}
          />
        </span>
        )}
      </div>
      <div className={cn(marker && INDENT[marker])}>{children(open)}</div>
    </div>
  );
}
