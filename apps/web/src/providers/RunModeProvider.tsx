import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { RUN_MODE_TOGGLE_ENABLED } from "@/lib/env";

/**
 * RunModeProvider — modo de execução do squad, global e sempre acessível.
 *
 * `auto` true = piloto automático (sessão roda direto, sem gates); false =
 * manual (a Flint pausa nos checkpoints framing/vencedora). O App monta com
 * `initialAuto` (auto é o default do totem); o default false do prop serve aos
 * testes. O estado é compartilhado por todo o flow (home → triagem → canvas)
 * para o toggle no PromptBar estar presente e coerente em qualquer momento.
 *
 * O `hitl` inicial vai na CRIAÇÃO da sessão (hitl = !auto), mas o motor v4 não
 * o lê: a pausa é decidida pela fase do squad (spec
 * `api-ai-squad-v4-hitl-pausa-da-fase`, D-1), e o toggle não muda a sessão que
 * já está rodando. Sem persistência: totem público não vaza a escolha pro
 * próximo.
 *
 * Com o seletor fora da tela (`RUN_MODE_TOGGLE_ENABLED` desligada, V1 de
 * 16/10) o `initialAuto` é ignorado e `auto` fica falso. O seletor volta (V2)
 * quando o motor voltar a ler o modo.
 */

interface RunModeContextValue {
  auto: boolean;
  setAuto: (auto: boolean) => void;
}

const RunModeContext = createContext<RunModeContextValue | null>(null);

export function RunModeProvider({
  children,
  initialAuto = false,
}: {
  children: ReactNode;
  /** Semente em memória (default manual) — usada por testes. Sem persistência.
      Só vale com o seletor na tela; fora dele, `auto` fica falso. */
  initialAuto?: boolean;
}) {
  const [auto, setAuto] = useState(RUN_MODE_TOGGLE_ENABLED && initialAuto);
  // Dep única `auto`: `setAuto` é o setter do useState, estável por contrato do
  // React (não há função própria fechando sobre estado neste provider).
  const value = useMemo(() => ({ auto, setAuto }), [auto]);
  return (
    <RunModeContext.Provider value={value}>
      {children}
    </RunModeContext.Provider>
  );
}

export function useRunMode(): RunModeContextValue {
  const ctx = useContext(RunModeContext);
  if (!ctx) throw new Error("useRunMode must be used within RunModeProvider");
  return ctx;
}
