/**
 * Formato dos valores de um `AttributeChip` (`value: string`). Fonte única de
 * como as tags de um atributo são juntadas e lidas — ninguém mais parte na
 * vírgula.
 *
 * Por que não vírgula: tag de texto livre tem vírgula ("Investe online, mas
 * prefere validar com assessor"; "R$ 3,4 mil a R$ 8,0 mil") e virava duas.
 *
 * Separador " | ": não aparece em texto de atributo e continua legível onde o
 * valor cru aparece — o backend escreve "rótulo: valor" num prompt, uma linha
 * por chip (`_atributos_em_texto`), e uma quebra de linha ali romperia o
 * formato.
 *
 * Valor sem "|" é do formato antigo (chips e grupos já gravados) e é partido na
 * vírgula. Por isso uma tag única que tem vírgula é gravada com o separador no
 * fim ("R$ 3,4 mil a R$ 8,0 mil |"): sem ele, a leitura legada a partiria.
 *
 * A leitura legada não parte em toda vírgula, porque os grupos já gravados têm tags
 * com vírgula ("R$ 3,5 mil a R$ 7,9 mil (19%)"; "Compra pela marca, mas troca se
 * faltar", que a ficha mostrava como "Mas troca se faltar"). A vírgula entre dois
 * dígitos é decimal e fica; o pedaço que começa com minúscula é continuação da tag
 * anterior, porque tag de atributo começa com maiúscula ou dígito.
 */

const SEPARADOR = "|";
const JUNCAO = ` ${SEPARADOR} `;
const VIRGULA_LEGADA = /,(?!\d)|(?<!\d),/;
const CONTINUACAO = /^\p{Ll}/u;

/** As tags de um valor de chip, no formato novo ou no legado (vírgula). */
export function lerValores(value: string | null | undefined): string[] {
  if (!value) return [];
  if (value.includes(SEPARADOR)) {
    return value
      .split(SEPARADOR)
      .map((t) => t.trim())
      .filter((t) => t.length > 0);
  }
  const tags: string[] = [];
  for (const pedaco of value.split(VIRGULA_LEGADA)) {
    const t = pedaco.trim();
    if (!t) continue;
    if (tags.length > 0 && CONTINUACAO.test(t)) tags[tags.length - 1] += `, ${t}`;
    else tags.push(t);
  }
  return tags;
}

/**
 * O que a pessoa digitou no campo de novo valor. Ali cada vírgula abre uma tag (a
 * decimal continua na tag), sem a regra de continuação, que serve ao valor legado.
 */
export function lerDigitados(texto: string): string[] {
  return texto
    .split(VIRGULA_LEGADA)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

/** As tags sem repetidas, comparando sem caixa; fica a primeira ocorrência. */
export function semRepetidos(valores: readonly string[]): string[] {
  return valores.filter(
    (v, i) => valores.findIndex((o) => o.toLowerCase() === v.toLowerCase()) === i,
  );
}

/** Junta tags num valor de chip que `lerValores` devolve intacto. */
export function juntarValores(valores: readonly string[]): string {
  // "|" dentro de uma tag seria lido como separador; vira "/".
  const limpos = valores
    .map((v) => v.split(SEPARADOR).join("/").trim())
    .filter((v) => v.length > 0);
  if (limpos.length === 1 && limpos[0].includes(",")) return `${limpos[0]}${JUNCAO.trimEnd()}`;
  return limpos.join(JUNCAO);
}

/**
 * Texto para exibir o valor cru: tags separadas por ", ". Valor legado sai como
 * foi gravado (ele já é a junção com vírgula; partir e rejuntar estragaria
 * "R$ 3,4 mil").
 */
export function exibirValores(value: string | null | undefined): string {
  if (!value) return "";
  if (!value.includes(SEPARADOR)) return value.trim();
  return lerValores(value).join(", ");
}
