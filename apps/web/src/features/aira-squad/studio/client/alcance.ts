/**
 * O alcance de cada camada do contexto do cliente, na primeira linha de todo editor
 * (spec 2026-10-19 §5.3): número e nomes, para ninguém escrever ali sem saber em
 * quantos squads aquilo vale. O nome do cliente entra sem artigo, porque o gênero
 * dele não se sabe ("Autocompara", "Itaú"); o do agente leva "o agente" na frente
 * pelo mesmo motivo.
 */

export type AmbitoDoAlcance =
  | "cliente"
  | "documentos"
  | "documento"
  | "squad"
  | "agente"
  | "complemento";

export interface ContextoDoAlcance {
  cliente: string;
  /** Os squads que o cliente pode rodar (associados e Geral), do `resumo`. */
  squads: { slug: string; nome: string }[];
  squadNome?: string;
  agenteNome?: string;
  /** Em quantos dos squads do cliente o agente atua. */
  agenteSquads?: number;
  /** Os nomes dos agentes que abrem o documento do acervo que o complemento acompanha
      (spec 2026-10-20 §5.3). */
  leitores?: string[];
}

/** "A, B e C". */
export const comE = (itens: string[]) =>
  itens.length <= 1 ? itens.join("") : `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;

export function fraseDeAlcance(ambito: AmbitoDoAlcance, ctx: ContextoDoAlcance): string {
  const { cliente, squads } = ctx;
  const n = squads.length;
  switch (ambito) {
    /* Curta e sem os nomes (20/10): com 14 squads a lista ocupava o editor inteiro. */
    case "cliente":
      return n === 0
        ? `Valem quando um squad rodar para ${cliente}.`
        : `Valem para todos os squads de ${cliente}.`;
    /* Sem o número (21/10): a conta do `resumo` (associados e Geral) não batia com a da
       seção Squads (só associados) nem com a do seletor do header, e três números para
       "os squads do cliente" na mesma tela liam como erro. "Documento" é o singular, do
       diálogo que guarda um anexo da sessão (spec 2026-10-20-anexos §5.2). */
    case "documentos":
    case "documento": {
      const estes = ambito === "documentos" ? "estes documentos" : "este documento";
      if (n === 0) {
        return ambito === "documentos"
          ? `Nenhum squad roda para ${cliente} ainda: os documentos ficam à espera de um.`
          : `Nenhum squad roda para ${cliente} ainda: o documento fica à espera de um.`;
      }
      if (n === 1) {
        return `Os agentes do squad ${squads[0].nome} podem consultar ${estes} em qualquer sessão.`;
      }
      return `Os agentes de todos os squads de ${cliente} podem consultar ${estes} em qualquer sessão.`;
    }
    case "squad":
      return `Só no ${ctx.squadNome ?? "squad"}, somadas às diretrizes gerais de ${cliente}. Em conflito, estas valem.`;
    case "agente": {
      const k = ctx.agenteSquads ?? 0;
      const onde = k === 1 ? `no squad de ${cliente} em que atua` : `nos ${k} squads de ${cliente} em que atua`;
      return `Só para o agente ${ctx.agenteNome ?? ""}, ${onde}. Em conflito com as diretrizes gerais de ${cliente}, estas valem.`;
    }
    case "complemento": {
      const leitores = ctx.leitores ?? [];
      const vence = "Em conflito com o texto do acervo, o complemento vale.";
      if (leitores.length === 0) {
        return `Nenhum agente dos squads de ${cliente} abre este documento: o complemento não chega a ninguém.`;
      }
      if (leitores.length === 1) {
        return `Chega ao agente ${leitores[0]} junto com este documento, nos squads de ${cliente}. ${vence}`;
      }
      return `Chega aos ${leitores.length} agentes que abrem este documento nos squads de ${cliente} (${comE(leitores)}). ${vence}`;
    }
  }
}
