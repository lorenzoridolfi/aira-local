/**
 * ResponsiveDialog / ResponsiveAlertDialog — drop-in replacement das primitives
 * do DS que escolhe Drawer (vaul, bottom-sheet) em viewports mobile e
 * Dialog/AlertDialog (Radix) em md+. Permite que callers escrevam o modal
 * uma vez e ganhem comportamento touch-friendly grátis.
 *
 * Uso:
 *   import { ResponsiveDialog, ResponsiveDialogContent, ... } from "@/components/shared/responsive-modal";
 *
 *   <ResponsiveDialog open={open} onOpenChange={setOpen}>
 *     <ResponsiveDialogContent className="max-w-[600px]">
 *       <ResponsiveDialogHeader>
 *         <ResponsiveDialogTitle>Editar persona</ResponsiveDialogTitle>
 *       </ResponsiveDialogHeader>
 *       <p>...</p>
 *     </ResponsiveDialogContent>
 *   </ResponsiveDialog>
 *
 * Notas:
 * - className do Content só aplica em desktop (Dialog). Em mobile (Drawer)
 *   use mobileClassName se precisar override (default Drawer ocupa full
 *   width, max-h 80vh).
 * - AlertDialogAction/Cancel em mobile viram <Button> dentro de DrawerClose
 *   (preserva semântica de "fecha + executa onClick").
 *
 * Pattern híbrido: se o uso firmar, promover esse helper para o aira-ui DS
 * em rodada dedicada e remover este arquivo.
 */
"use client";

import * as React from "react";
import { X } from "lucide-react";
import { VisuallyHidden } from "@aira/ui/components/visually-hidden";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@aira/ui/components/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@aira/ui/components/alert-dialog";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@aira/ui/components/drawer";
import { useIsMobile } from "@aira/ui/components/use-mobile";
import { Button } from "@aira/ui/components/button";
import { cn } from "@/lib/utils";

type Mode = "dialog" | "alert";
type Direction = "bottom" | "top" | "left" | "right";
const ResponsiveModalContext = React.createContext<{
  isMobile: boolean;
  mode: Mode;
  direction: Direction;
}>({
  isMobile: false,
  mode: "dialog",
  direction: "bottom",
});

/* ── Drawer close button (X superior) ──
 * Vaul tem swipe-to-close mas a affordance não é explícita o suficiente
 * pra todos usuários. Replicamos o X do DialogContent dentro do
 * DrawerContent automaticamente. Caller pode esconder com `[&_[data-slot=drawer-builtin-close]]:hidden`
 * via mobileClassName se precisar (ex.: viewer com header próprio).
 */
function DrawerBuiltInClose(_: { direction: Direction }) {
  // Convenção universal: X no top-right do content, independente da direção.
  return (
    <DrawerClose
      data-slot="drawer-builtin-close"
      aria-label="Fechar"
      className="ring-offset-background focus-visible:ring-ring absolute right-3 top-3 z-10 rounded-sm p-1 text-muted-foreground/60 transition-colors hover:bg-accent/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-offset-2 focus:outline-hidden disabled:pointer-events-none"
    >
      <X className="h-4 w-4" />
    </DrawerClose>
  );
}

/* ── ResponsiveDialog ── */

type ResponsiveDialogProps = React.ComponentProps<typeof Dialog> & {
  /**
   * Direção do drawer em mobile. Default `"bottom"` (sheet padrão).
   * Use `"right"` para modais com layout lateral (sidebar + main),
   * que ficam comprimidos em bottom-drawer. Right toma 75% da
   * largura e altura full, preservando o pattern de side-nav.
   */
  mobileDirection?: Direction;
};

function ResponsiveDialog({ mobileDirection = "bottom", ...props }: ResponsiveDialogProps) {
  const isMobile = useIsMobile();
  // Memo ANTES do early return (regra dos hooks), cobrindo os dois ramos.
  // Deps: `isMobile` (escolhe o ramo) e `mobileDirection` (lido só no mobile).
  // `mode` é literal e `direction: "bottom"` do desktop é constante.
  const ctx = React.useMemo(
    () =>
      isMobile
        ? { isMobile: true, mode: "dialog" as const, direction: mobileDirection }
        : { isMobile: false, mode: "dialog" as const, direction: "bottom" as const },
    [isMobile, mobileDirection],
  );
  if (isMobile) {
    return (
      <ResponsiveModalContext.Provider value={ctx}>
        <Drawer
          direction={mobileDirection}
          {...(props as React.ComponentProps<typeof Drawer>)}
        />
      </ResponsiveModalContext.Provider>
    );
  }
  return (
    <ResponsiveModalContext.Provider value={ctx}>
      <Dialog {...props} />
    </ResponsiveModalContext.Provider>
  );
}

function ResponsiveDialogTrigger(props: React.ComponentProps<typeof DialogTrigger>) {
  const { isMobile } = React.useContext(ResponsiveModalContext);
  const Comp = isMobile ? DrawerTrigger : DialogTrigger;
  return <Comp {...props} />;
}

type ResponsiveContentProps = React.ComponentProps<typeof DialogContent> & {
  /** Classes aplicadas ao DrawerContent em mobile. Em desktop é ignorado. */
  mobileClassName?: string;
};

function ResponsiveDialogContent({
  className,
  mobileClassName,
  children,
  ...props
}: ResponsiveContentProps) {
  const { isMobile, direction } = React.useContext(ResponsiveModalContext);
  if (isMobile) {
    return (
      <DrawerContent
        className={mobileClassName}
        {...(props as React.ComponentProps<typeof DrawerContent>)}
      >
        <DrawerBuiltInClose direction={direction} />
        {/* Description sr-only default (Radix/vaul a11y). Se caller renderiza
            sua própria ResponsiveDialogDescription, o context guarda o último
            id registrado e usa aquele. */}
        <VisuallyHidden asChild>
          <DrawerDescription>Diálogo</DrawerDescription>
        </VisuallyHidden>
        {children}
      </DrawerContent>
    );
  }
  return (
    <DialogContent className={className} {...props}>
      <VisuallyHidden asChild>
        <DialogDescription>Diálogo</DialogDescription>
      </VisuallyHidden>
      {children}
    </DialogContent>
  );
}

function ResponsiveDialogHeader({
  className,
  ...props
}: React.ComponentProps<typeof DialogHeader>) {
  const { isMobile } = React.useContext(ResponsiveModalContext);
  const Comp = isMobile ? DrawerHeader : DialogHeader;
  // mb-4 dobra o espaço entre o bloco título+descrição e o conteúdo abaixo
  // (gap-4 do DialogContent + mb-4 = 32px). Padroniza o ritmo vertical em todos
  // os modais sem caller precisar lembrar.
  return <Comp className={cn("mb-4", className)} {...props} />;
}

function ResponsiveDialogFooter(props: React.ComponentProps<typeof DialogFooter>) {
  const { isMobile } = React.useContext(ResponsiveModalContext);
  const Comp = isMobile ? DrawerFooter : DialogFooter;
  return <Comp {...props} />;
}

function ResponsiveDialogTitle(props: React.ComponentProps<typeof DialogTitle>) {
  const { isMobile } = React.useContext(ResponsiveModalContext);
  const Comp = isMobile ? DrawerTitle : DialogTitle;
  return <Comp {...props} />;
}

function ResponsiveDialogDescription(
  props: React.ComponentProps<typeof DialogDescription>,
) {
  const { isMobile } = React.useContext(ResponsiveModalContext);
  const Comp = isMobile ? DrawerDescription : DialogDescription;
  return <Comp {...props} />;
}

function ResponsiveDialogClose(props: React.ComponentProps<typeof DialogClose>) {
  const { isMobile } = React.useContext(ResponsiveModalContext);
  const Comp = isMobile ? DrawerClose : DialogClose;
  return <Comp {...props} />;
}

/* ── ResponsiveAlertDialog ── */

type ResponsiveAlertDialogProps = React.ComponentProps<typeof AlertDialog> & {
  mobileDirection?: Direction;
};

function ResponsiveAlertDialog({ mobileDirection = "bottom", ...props }: ResponsiveAlertDialogProps) {
  const isMobile = useIsMobile();
  // Mesmo racional do ResponsiveDialog: memo único antes do early return.
  const ctx = React.useMemo(
    () =>
      isMobile
        ? { isMobile: true, mode: "alert" as const, direction: mobileDirection }
        : { isMobile: false, mode: "alert" as const, direction: "bottom" as const },
    [isMobile, mobileDirection],
  );
  if (isMobile) {
    return (
      <ResponsiveModalContext.Provider value={ctx}>
        <Drawer
          direction={mobileDirection}
          {...(props as React.ComponentProps<typeof Drawer>)}
        />
      </ResponsiveModalContext.Provider>
    );
  }
  return (
    <ResponsiveModalContext.Provider value={ctx}>
      <AlertDialog {...props} />
    </ResponsiveModalContext.Provider>
  );
}

function ResponsiveAlertDialogTrigger(
  props: React.ComponentProps<typeof AlertDialogTrigger>,
) {
  const { isMobile } = React.useContext(ResponsiveModalContext);
  const Comp = isMobile ? DrawerTrigger : AlertDialogTrigger;
  return <Comp {...props} />;
}

function ResponsiveAlertDialogContent({
  className,
  mobileClassName,
  children,
  ...props
}: React.ComponentProps<typeof AlertDialogContent> & { mobileClassName?: string }) {
  const { isMobile, direction } = React.useContext(ResponsiveModalContext);
  if (isMobile) {
    return (
      <DrawerContent
        className={mobileClassName}
        {...(props as React.ComponentProps<typeof DrawerContent>)}
      >
        <DrawerBuiltInClose direction={direction} />
        <VisuallyHidden asChild>
          <DrawerDescription>Confirmação</DrawerDescription>
        </VisuallyHidden>
        {children}
      </DrawerContent>
    );
  }
  return (
    <AlertDialogContent className={className} {...props}>
      <VisuallyHidden asChild>
        <AlertDialogDescription>Confirmação</AlertDialogDescription>
      </VisuallyHidden>
      {children}
    </AlertDialogContent>
  );
}

function ResponsiveAlertDialogHeader({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogHeader>) {
  const { isMobile } = React.useContext(ResponsiveModalContext);
  const Comp = isMobile ? DrawerHeader : AlertDialogHeader;
  return <Comp className={cn("mb-4", className)} {...props} />;
}

function ResponsiveAlertDialogFooter(
  props: React.ComponentProps<typeof AlertDialogFooter>,
) {
  const { isMobile } = React.useContext(ResponsiveModalContext);
  const Comp = isMobile ? DrawerFooter : AlertDialogFooter;
  return <Comp {...props} />;
}

function ResponsiveAlertDialogTitle(
  props: React.ComponentProps<typeof AlertDialogTitle>,
) {
  const { isMobile } = React.useContext(ResponsiveModalContext);
  const Comp = isMobile ? DrawerTitle : AlertDialogTitle;
  return <Comp {...props} />;
}

function ResponsiveAlertDialogDescription(
  props: React.ComponentProps<typeof AlertDialogDescription>,
) {
  const { isMobile } = React.useContext(ResponsiveModalContext);
  const Comp = isMobile ? DrawerDescription : AlertDialogDescription;
  return <Comp {...props} />;
}

/**
 * Em mobile vira <Button> dentro de DrawerClose (preserva semântica de
 * "executa onClick + fecha o modal" que o AlertDialogAction tem nativo).
 */
function ResponsiveAlertDialogAction({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogAction>) {
  const { isMobile } = React.useContext(ResponsiveModalContext);
  if (isMobile) {
    return (
      <DrawerClose asChild>
        <Button
          className={className}
          {...(props as unknown as React.ComponentProps<typeof Button>)}
        />
      </DrawerClose>
    );
  }
  return <AlertDialogAction className={className} {...props} />;
}

function ResponsiveAlertDialogCancel({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogCancel>) {
  const { isMobile } = React.useContext(ResponsiveModalContext);
  if (isMobile) {
    return (
      <DrawerClose asChild>
        <Button
          variant="outline"
          className={className}
          {...(props as unknown as React.ComponentProps<typeof Button>)}
        />
      </DrawerClose>
    );
  }
  return <AlertDialogCancel className={className} {...props} />;
}

export {
  ResponsiveDialog,
  ResponsiveDialogTrigger,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogFooter,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
  ResponsiveDialogClose,
  ResponsiveAlertDialog,
  ResponsiveAlertDialogTrigger,
  ResponsiveAlertDialogContent,
  ResponsiveAlertDialogHeader,
  ResponsiveAlertDialogFooter,
  ResponsiveAlertDialogTitle,
  ResponsiveAlertDialogDescription,
  ResponsiveAlertDialogAction,
  ResponsiveAlertDialogCancel,
};
