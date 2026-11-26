import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ResponsiveAlertDialog,
  ResponsiveAlertDialogAction,
  ResponsiveAlertDialogCancel,
  ResponsiveAlertDialogContent,
  ResponsiveAlertDialogDescription,
  ResponsiveAlertDialogFooter,
  ResponsiveAlertDialogHeader,
  ResponsiveAlertDialogTitle,
} from "@/components/shared/responsive-modal";
import { buttonVariants } from "@aira/ui/components/button";
import { cn } from "@aira/ui/lib/utils";

interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "destructive";
}

type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((v: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((options) => {
    // Resolve qualquer promise órfã antes de atribuir novo resolver,
    // evitando Promise pendurada se confirm() for chamado de novo
    // antes do usuário responder.
    resolverRef.current?.(false);
    setOpts(options);
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  const close = (value: boolean) => {
    setOpen(false);
    resolverRef.current?.(value);
    resolverRef.current = null;
  };

  // Ao desmontar, resolve qualquer promise pendente como false para
  // não deixar callers em `await confirm(...)` pendurados para sempre.
  useEffect(
    () => () => {
      resolverRef.current?.(false);
      resolverRef.current = null;
    },
    [],
  );

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <ResponsiveAlertDialog
        open={open}
        onOpenChange={(v) => {
          if (!v) close(false);
        }}
      >
        <ResponsiveAlertDialogContent mobileClassName="px-4">
          <ResponsiveAlertDialogHeader>
            <ResponsiveAlertDialogTitle>{opts?.title}</ResponsiveAlertDialogTitle>
            {opts?.description && (
              <ResponsiveAlertDialogDescription>
                {opts.description}
              </ResponsiveAlertDialogDescription>
            )}
          </ResponsiveAlertDialogHeader>
          <ResponsiveAlertDialogFooter>
            <ResponsiveAlertDialogCancel onClick={() => close(false)}>
              {opts?.cancelLabel ?? "Cancelar"}
            </ResponsiveAlertDialogCancel>
            <ResponsiveAlertDialogAction
              className={cn(
                opts?.tone === "destructive" &&
                  buttonVariants({ variant: "destructive" }),
              )}
              onClick={() => close(true)}
            >
              {opts?.confirmLabel ?? "Confirmar"}
            </ResponsiveAlertDialogAction>
          </ResponsiveAlertDialogFooter>
        </ResponsiveAlertDialogContent>
      </ResponsiveAlertDialog>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm must be used within ConfirmProvider");
  return ctx;
}
