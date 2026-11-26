/**
 * O rascunho não salvo de um editor, visto por quem monta a tela em volta dele.
 *
 * O plano do Squad Studio guarda o rascunho na loja da aba, e o F5, o fechar da aba e
 * o clique na sidebar (que recarrega a página) o perdiam em silêncio. Aqui cada editor
 * avisa quando tem rascunho, e quem troca de vista pergunta antes de desmontar. O
 * `beforeunload` cobre o F5, o fechar da aba e a navegação que recarrega a página.
 *
 * Sem o provider, os hooks não fazem nada: a mesma peça serve onde ninguém pergunta.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  type ReactNode,
} from "react";

interface RascunhoSujo {
  marcar: (id: string, sujo: boolean) => void;
  /** Há algum editor com texto não salvo. */
  temSujo: () => boolean;
}

const RascunhoSujoContext = createContext<RascunhoSujo | null>(null);

export const AVISO_DE_RASCUNHO = "Há texto não salvo. Sair e perder o que foi escrito?";

export function RascunhoSujoProvider({ children }: { children: ReactNode }) {
  const sujos = useRef(new Set<string>());
  const valor = useMemo<RascunhoSujo>(
    () => ({
      marcar: (id, sujo) => {
        if (sujo) sujos.current.add(id);
        else sujos.current.delete(id);
      },
      temSujo: () => sujos.current.size > 0,
    }),
    [],
  );
  useEffect(() => {
    const avisa = (e: BeforeUnloadEvent) => {
      /* O texto do diálogo é do navegador; aqui só se pede que ele apareça. */
      if (sujos.current.size > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", avisa);
    return () => window.removeEventListener("beforeunload", avisa);
  }, []);
  return <RascunhoSujoContext.Provider value={valor}>{children}</RascunhoSujoContext.Provider>;
}

/** O editor avisa se tem rascunho; desmontado, deixa de contar. */
export function useAvisaRascunho(sujo: boolean) {
  const ctx = useContext(RascunhoSujoContext);
  const id = useId();
  useEffect(() => {
    if (!ctx) return;
    ctx.marcar(id, sujo);
    return () => ctx.marcar(id, false);
  }, [ctx, id, sujo]);
}

/** Quem troca de vista pergunta antes: `true` libera a troca. Sem rascunho, libera sem
    perguntar; sem provider, idem. */
export function useConfirmaSairDoRascunho(): () => boolean {
  const ctx = useContext(RascunhoSujoContext);
  return useCallback(() => {
    if (!ctx?.temSujo()) return true;
    return window.confirm(AVISO_DE_RASCUNHO);
  }, [ctx]);
}
