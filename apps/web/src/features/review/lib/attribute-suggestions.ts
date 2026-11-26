/**
 * Sugestões de valor por atributo, só onde o conjunto é fechado. As chaves são os
 * ids fixos que o motor devolve (`gerador_personas.py`, ficha demográfica). Faixa
 * etária e renda dependem do briefing, e ocupação e comportamentais são abertos
 * (os comportamentais o motor inventa a cada grupo): uma lista fixa seria ruído.
 *
 * A classe segue os estratos que o motor espera (A, B1, B2, C1, C2, D, E, no schema
 * e no prompt): o `_classe_tokens` lê "Classe B" como `B`, que não casa com o `B1` da
 * persona, e o `_corrigir_classe_social` trocaria a classe de todas elas pelo chip.
 */
const SUGGESTIONS_BY_ATTRIBUTE: Record<string, string[]> = {
  genero: ["Feminino", "Masculino", "Não binário"],
  escolaridade: [
    "Ensino fundamental",
    "Ensino médio",
    "Superior incompleto",
    "Superior completo",
    "Pós-graduação",
    "Mestrado",
    "Doutorado",
  ],
  estado_civil: ["Solteiro(a)", "Casado(a) ou em união estável", "Divorciado(a)", "Viúvo(a)"],
  classe_social: [
    "Classe A",
    "Classe B1",
    "Classe B2",
    "Classe C1",
    "Classe C2",
    "Classe D",
    "Classe E",
  ],
  localizacao: [
    "São Paulo",
    "Rio de Janeiro",
    "Belo Horizonte",
    "Brasília",
    "Salvador",
    "Fortaleza",
    "Recife",
    "Curitiba",
    "Porto Alegre",
    "Manaus",
    "Belém",
    "Goiânia",
  ],
};

/**
 * O valor sem o percentual do motor, sem acento, em minúsculas e sem o "Classe " da
 * frente: o motor devolve a classe como "B1" e a ficha gravada como "Classe B1".
 */
function normalize(value: string): string {
  return value
    .replace(/\s*\(\d+(?:[.,]\d+)?%\)\s*$/, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/^classe\s+/, "");
}

/**
 * As sugestões que ainda faltam na linha. Um valor conta como presente quando é a
 * sugestão (com ou sem percentual) ou a detalha: "Ensino médio completo (25%)"
 * cobre "Ensino médio".
 */
export function suggestionsFor(attributeId: string, values: string[]): string[] {
  const presentes = values.map(normalize);
  return (SUGGESTIONS_BY_ATTRIBUTE[attributeId] ?? []).filter((s) => {
    const alvo = normalize(s);
    return !presentes.some((v) => v === alvo || v.startsWith(`${alvo} `));
  });
}
