/**
 * Marcador de "dado não previsto no catálogo".
 *
 * A fornada de inovação (formato antigo) não trouxe alguns campos que o
 * schema v2 espera (ex.: `leadTitle`, o cargo do lead). Em vez de inventar
 * o dado, marcamos o campo como "não previsto" e a UI o destaca em amber
 * (ver componente NotProvided) para o designer corrigir depois.
 *
 * O valor sentinela é o próprio texto: onde a UI ainda não foi instrumentada,
 * degrada para o texto literal "não previsto" em vez de quebrar.
 */
export const NOT_PROVIDED = "não previsto";

/** True quando o valor é o sentinela de campo não previsto. */
export function isNotProvided(value: string | undefined | null): boolean {
  return value === NOT_PROVIDED;
}
