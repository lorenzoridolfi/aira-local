"use client";

import * as React from "react";
import * as SheetPrimitive from "@radix-ui/react-dialog";
import { XIcon } from "lucide-react";

import { cn } from "../lib/utils";

function Sheet({ ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

const SheetTrigger = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Trigger
    ref={ref}
    data-slot="sheet-trigger"
    className={className}
    {...props}
  />
));
SheetTrigger.displayName = SheetPrimitive.Trigger.displayName;

const SheetClose = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Close>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Close>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Close
    ref={ref}
    data-slot="sheet-close"
    className={className}
    {...props}
  />
));
SheetClose.displayName = SheetPrimitive.Close.displayName;

function SheetPortal({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />;
}

/* A PINTURA do véu, separada do motion: o overlay do Radix ganha os dois, e o
   véu estático de `staticOverlay` ganha só a pintura mais um fade próprio — ele
   não recebe `data-state`, que quem escreve é a Presence do Radix. Uma lista só
   porque duas divergiriam no primeiro ajuste de opacidade. */
const OVERLAY_PAINT =
  "fixed inset-0 z-50 bg-black/60 dark:bg-[#1e1e23]/65 backdrop-blur-[2px]";
/* A CURVA do sheet, aplicada à ANIMAÇÃO e não a uma transition.
   `ease-*` alimenta `--tw-ease`, que é o que `--animate-in`/`--animate-out` leem
   (ver tw-animate-css). Antes a curva estava num `transition-timing-function`
   inline que não regia coisa alguma: quem move o painel é keyframe.

   `cubic-bezier(0.32,0.72,0,1)` é a curva de painel deslizante (a mesma do vaul
   e das sheets do iOS): sai com aceleração curta e chega desacelerando longo.
   A anterior era `(0.16,1,0.3,1)` — easeOutExpo, que dispara quase toda a
   distância nos primeiros quadros; com 300ms o painel parecia SALTAR para o
   lugar em vez de deslizar até ele. */
const SHEET_EASE = "ease-[cubic-bezier(0.32,0.72,0,1)]";

/* ⚠ `fill-mode-both` NÃO é enfeite. O `--animate-in` do tw-animate-css termina em
   `var(--tw-animation-fill-mode, none)` — sem fill-mode, um `delay-*` faz o
   elemento ser PINTADO no estado final durante o delay e só então saltar para o
   começo do keyframe. É exatamente o "pisca/quica" que o painel tinha: aparecia
   no lugar, sumia para a direita, e só então deslizava. */
const OVERLAY_MOTION = [
  "data-[state=open]:animate-in data-[state=open]:fade-in-0",
  "data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
  /* O véu acompanha o painel: mesma duração, para os dois pousarem juntos. */
  "fill-mode-both data-[state=open]:duration-500 data-[state=closed]:duration-350",
  SHEET_EASE,
].join(" ");

const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Overlay
    ref={ref}
    data-slot="sheet-overlay"
    className={cn(OVERLAY_PAINT, OVERLAY_MOTION, className)}
    {...props}
  />
));
SheetOverlay.displayName = SheetPrimitive.Overlay.displayName;

const SheetContent = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content> & {
    side?: "top" | "right" | "bottom" | "left";
    /** Nó onde o portal monta. Sem ele o sheet sai no `document.body` e é
        sempre da JANELA — não há como confiná-lo a uma região da tela. Com um
        nó posicionado aqui, mais `className="absolute"`, o sheet passa a ser
        daquela região, e o que estiver fora dela (um header, por exemplo)
        continua visível e clicável. */
    container?: React.ComponentProps<typeof SheetPrimitive.Portal>["container"];
    /** Classes do véu — o único jeito de reposicioná-lo (`absolute`) ou
        re-empilhá-lo (`z-*`) sem forkar o componente, já que ele é renderizado
        aqui dentro e não pelo consumidor. */
    overlayClassName?: string;
    /** Véu para `<Sheet modal={false}>`. O overlay do Radix NÃO renderiza fora
        do modo modal — é `context.modal ? <Presence…/> : null` no
        `@radix-ui/react-dialog` —, então um sheet não-modal ficaria sem véu
        nenhum. Com isto ele vira um `div` de mesma pintura; clicar nele é "fora
        do conteúdo", e o DismissableLayer fecha sem fiação extra.

        Use quando o resto da tela precisa continuar ALCANÇÁVEL com o sheet
        aberto. O preço é o do não-modal: sem foco preso, sem trava de scroll e
        sem `aria-hidden` no que ficou atrás. */
    staticOverlay?: boolean;
  }
>((
  {
    side = "right",
    className,
    children,
    container,
    overlayClassName,
    staticOverlay = false,
    ...props
  },
  ref,
) => (
  <SheetPortal container={container}>
    {staticOverlay ? (
      <div
        data-slot="sheet-overlay"
        className={cn(
          OVERLAY_PAINT,
          "animate-in fade-in-0 fill-mode-both duration-500",
          SHEET_EASE,
          overlayClassName,
        )}
      />
    ) : (
      <SheetOverlay className={overlayClassName} />
    )}
    <SheetPrimitive.Content
      ref={ref}
      data-slot="sheet-content"
      className={cn(
        "bg-background fixed z-50 flex flex-col gap-4 shadow-2xl",
        /* Sem `transition-all`: ele e o keyframe disputavam `transform` e
           `opacity`, e no fim da animação — com fill-mode `none` — o valor
           voltava ao base e a transition ANIMAVA essa volta. Era a segunda
           metade do "quica". Quem move o painel é o keyframe, e só ele. */
        "data-[state=open]:animate-in data-[state=closed]:animate-out fill-mode-both",
        /* Sem `delay` na abertura: o painel entra junto com o véu. O delay que
           havia aqui era o que fazia o painel piscar antes de deslizar. */
        /* 500ms na entrada, 350 na saída. Sair mais rápido que entrar é o
           padrão de painel deslizante: entrar é apresentação, sair é sumir do
           caminho. Os 300/200 anteriores liam como um corte seco. */
        "data-[state=open]:duration-500 data-[state=closed]:duration-350",
        SHEET_EASE,
        side === "right" &&
        "data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm",
        side === "left" &&
        "data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm",
        side === "top" &&
        "data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top inset-x-0 top-0 h-auto border-b",
        side === "bottom" &&
        "data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom inset-x-0 bottom-0 h-auto border-t",
        className,
      )}
      {...props}
    >
      {children}
      {/* <SheetPrimitive.Close className="ring-offset-background focus:ring-ring data-[state=open]:bg-secondary absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none">
        <XIcon className="size-4" />
        <span className="sr-only">Close</span>
      </SheetPrimitive.Close> */}
    </SheetPrimitive.Content>
  </SheetPortal>
));
SheetContent.displayName = SheetPrimitive.Content.displayName;

const SheetHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    data-slot="sheet-header"
    className={cn("flex flex-col gap-1.5 p-4", className)}
    {...props}
  />
));
SheetHeader.displayName = "SheetHeader";

const SheetFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    data-slot="sheet-footer"
    className={cn("mt-auto flex flex-col gap-2 p-4", className)}
    {...props}
  />
));
SheetFooter.displayName = "SheetFooter";

const SheetTitle = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Title
    ref={ref}
    data-slot="sheet-title"
    className={cn("text-foreground font-semibold", className)}
    {...props}
  />
));
SheetTitle.displayName = SheetPrimitive.Title.displayName;

const SheetDescription = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Description
    ref={ref}
    data-slot="sheet-description"
    className={cn("text-muted-foreground text-sm", className)}
    {...props}
  />
));
SheetDescription.displayName = SheetPrimitive.Description.displayName;

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
};

