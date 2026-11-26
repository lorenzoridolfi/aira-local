/**
 * O endereço de um método na biblioteca, a partir do nome que a pessoa escreveu.
 *
 * Morava no `PickMethodDialog` enquanto o cadastro de método acontecia lá dentro. Na T18
 * de `studio-agentes-sem-mock` esse gesto saiu da ficha do agente (D-3 / ASM-14) e o
 * diálogo virou seletor puro — o único chamador que sobrou é a estante de Métodos, que é
 * de onde se cadastra. Quando a spec `studio-metodos-crud` fechar, isto vai junto com
 * ela.
 */

/**
 * `Mapa de tensões` → `mapa-de-tensoes`. Sem acento, sem símbolo e sem colisão:
 * um slug repetido trocaria o card de quem já usa o método homônimo, e o
 * reducer do estúdio RECUSA `method/create` com slug existente — a desambiguação
 * tem de acontecer aqui, ou a confirmação não gravaria nada e ninguém saberia.
 */
export function slugDeMetodo(nome: string, emUso: readonly string[]): string {
  const base =
    nome
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "metodo";
  if (!emUso.includes(base)) return base;
  let n = 2;
  while (emUso.includes(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}
