import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

let mutationIdCounter = 0;

interface MutationOptions<TArgs extends unknown[], TResult> {
  /** Função assíncrona a ser executada. */
  mutationFn: (...args: TArgs) => Promise<TResult>;
  /** Mensagem do toast.success. Se ausente, não exibe sucesso. */
  successMessage?: string | ((result: TResult, ...args: TArgs) => string);
  /** Mensagem do toast.error. Padrão: "Não foi possível completar. Tente novamente." */
  errorMessage?: string | ((error: unknown, ...args: TArgs) => string);
  /** Callback de sucesso (antes do toast). */
  onSuccess?: (result: TResult, ...args: TArgs) => void;
  /** Callback de erro (depois do toast). */
  onError?: (error: unknown, ...args: TArgs) => void;
}

interface MutationState<TArgs extends unknown[], TResult> {
  mutate: (...args: TArgs) => Promise<TResult | undefined>;
  isPending: boolean;
  error: unknown;
  reset: () => void;
}

export function useMutation<TArgs extends unknown[], TResult>(
  options: MutationOptions<TArgs, TResult>,
): MutationState<TArgs, TResult> {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const lastArgsRef = useRef<TArgs | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const isMountedRef = useRef(true);
  // ID estável por instância — toasts de erro desta mutation usam o mesmo
  // id para que retries sucessivos substituam o toast anterior em vez de
  // empilhar na tela.
  const toastIdRef = useRef(`mutation-${++mutationIdCounter}`);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const mutate = useCallback(
    async (...args: TArgs): Promise<TResult | undefined> => {
      const opts = optionsRef.current;
      lastArgsRef.current = args;
      setIsPending(true);
      setError(null);
      try {
        const result = await opts.mutationFn(...args);
        opts.onSuccess?.(result, ...args);
        if (opts.successMessage) {
          const msg =
            typeof opts.successMessage === "function"
              ? opts.successMessage(result, ...args)
              : opts.successMessage;
          toast.success(msg);
        }
        return result;
      } catch (err) {
        if (isMountedRef.current) setError(err);
        opts.onError?.(err, ...args);
        const msg =
          typeof opts.errorMessage === "function"
            ? opts.errorMessage(err, ...args)
            : (opts.errorMessage ??
              "Não foi possível completar. Tente novamente.");
        toast.error(msg, {
          id: toastIdRef.current,
          action: lastArgsRef.current
            ? {
                label: "Tentar de novo",
                onClick: () => {
                  if (lastArgsRef.current)
                    // mutate já trata o erro no catch acima; este catch cobre
                    // apenas uma falha inesperada do próprio tratamento, para
                    // que ela não vire unhandled rejection silenciosa.
                    mutate(...lastArgsRef.current).catch(
                      (retryErr: unknown) => {
                        if (isMountedRef.current) setError(retryErr);
                      },
                    );
                },
              }
            : undefined,
        });
        return undefined;
      } finally {
        if (isMountedRef.current) setIsPending(false);
      }
    },
    [],
  );

  const reset = useCallback(() => {
    setError(null);
    setIsPending(false);
    lastArgsRef.current = null;
  }, []);

  return { mutate, isPending, error, reset };
}
