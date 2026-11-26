import type { ObjectiveChain } from "../../lib/studio-types";

/**
 * O alvo da sessão em duas formas, e a tradução entre elas.
 *
 * O autor escreve TRÊS ELOS (`ObjectiveChain`, rascunho local); o motor lê UM
 * TEXTO (`context_strategic`, chave do manifesto que o runner entrega só ao
 * orquestrador). Até 2026-09-03 as duas formas eram dois campos de formulário
 * pedindo a mesma coisa — e a forma pior, a prosa, era a única com leitor.
 *
 * Aqui elas viram uma: os elos são a entrada, o texto é derivado. O que torna
 * o ciclo honesto é `ehDerivado` — a garantia de que a seção só sobrescreve o
 * que ela mesma escreveu, deixando intacta a prosa vinda de um manifesto antigo
 * ou da aba Code.
 */

export const CADEIA_VAZIA: ObjectiveChain = { goal: "", decision: "", truth: "" };

export const ELOS: { campo: keyof ObjectiveChain; label: string; exemplo: string }[] = [
  {
    campo: "goal",
    label: "Objetivo maior",
    exemplo: "Ex.: crescer em receita recorrente no varejo alimentar",
  },
  {
    campo: "decision",
    label: "Decisão que esta sessão apoia",
    exemplo: "Ex.: entrar ou não em entrega expressa neste ano",
  },
  {
    campo: "truth",
    label: "O que precisa ser verdade",
    exemplo: "Ex.: saber qual segmento sustenta a operação, e a que custo",
  },
];

function linhasDe(texto: string): string[] {
  return texto
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Os elos como o texto que o motor lê. Os rótulos SÃO o formato: é por eles
    que `cadeiaDeTexto` reconhece, na volta, o que saiu daqui. Elo vazio não
    vira linha — o texto diz o que foi respondido, não o que foi perguntado. */
export function textoDaCadeia(cadeia: ObjectiveChain): string {
  return ELOS.map(({ campo, label }) =>
    cadeia[campo].trim() ? `${label}: ${cadeia[campo].trim()}` : null,
  )
    .filter((l): l is string => l !== null)
    .join("\n");
}

/** Escrito por esta forma? Só quando TODA linha começa por um dos rótulos —
    uma única linha de prosa já basta para o texto ser tratado como do autor. */
export function ehDerivado(texto: string): boolean {
  const linhas = linhasDe(texto);
  return linhas.length > 0 && linhas.every((l) => ELOS.some((e) => l.startsWith(`${e.label}: `)));
}

/** A volta: o texto derivado outra vez nos três elos. Fecha o ciclo com o
    manifesto e com a aba Code — sem isto, reabrir o squad mostraria os campos
    vazios com o alvo gravado no YAML. `null` quando o texto não saiu daqui. */
export function cadeiaDeTexto(texto: string): ObjectiveChain | null {
  if (!ehDerivado(texto)) return null;
  const cadeia = { ...CADEIA_VAZIA };
  for (const linha of linhasDe(texto)) {
    const elo = ELOS.find((e) => linha.startsWith(`${e.label}: `));
    if (elo) cadeia[elo.campo] = linha.slice(elo.label.length + 2);
  }
  return cadeia;
}

/** A cadeia e o texto atualizados de uma vez, respeitando a prosa do autor.
    Devolve o `contextStrategic` inalterado quando ele não saiu daqui. */
export function aplicarElo(
  atual: { objectiveChain?: ObjectiveChain; contextStrategic?: string },
  campo: keyof ObjectiveChain,
  valor: string,
): { objectiveChain: ObjectiveChain; contextStrategic: string } {
  const cadeia = { ...(atual.objectiveChain ?? CADEIA_VAZIA), [campo]: valor };
  const texto = atual.contextStrategic ?? "";
  // Só sobrescreve o que ele mesmo escreveu. É §6.9 ("a IA propõe forma; o
  // especialista decide conteúdo") aplicado a um campo com duas portas de
  // entrada: esta seção e o YAML.
  const podeEscrever = texto.trim() === "" || ehDerivado(texto);
  return {
    objectiveChain: cadeia,
    contextStrategic: podeEscrever ? textoDaCadeia(cadeia) : texto,
  };
}
