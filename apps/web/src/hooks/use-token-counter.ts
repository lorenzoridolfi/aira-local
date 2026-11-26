import { useMemo } from "react";

interface TokenCounterOptions {
  /** Limite duro de caracteres. Padrão: 8000. */
  maxChars?: number;
  /** Ratio a partir do qual o estado vira "warn". Padrão: 0.8. */
  warnAt?: number;
}

interface TokenCounterResult {
  chars: number;
  maxChars: number;
  approxTokens: number;
  ratio: number;
  state: "ok" | "warn" | "over";
  label: string;
}

function resolveState(ratio: number, warnAt: number): TokenCounterResult["state"] {
  if (ratio >= 1) return "over";
  if (ratio >= warnAt) return "warn";
  return "ok";
}

export function useTokenCounter(
  text: string,
  opts: TokenCounterOptions = {},
): TokenCounterResult {
  const maxChars = opts.maxChars ?? 8000;
  const warnAt = opts.warnAt ?? 0.8;
  return useMemo(() => {
    const chars = text.length;
    const approxTokens = Math.ceil(chars / 4);
    const ratio = chars / maxChars;
    const state: TokenCounterResult["state"] = resolveState(ratio, warnAt);
    return {
      chars,
      maxChars,
      approxTokens,
      ratio,
      state,
      label: `${chars.toLocaleString("pt-BR")} / ${maxChars.toLocaleString("pt-BR")} caracteres`,
    };
  }, [text, maxChars, warnAt]);
}
