/**
 * Remove hifens das duas pontas em tempo linear.
 *
 * Existe para substituir `/^-+|-+$/g`, que o SonarQube aponta como vulnerável a
 * backtracking super-linear (typescript:S5852) — e é: medido em O(n²). Numa entrada
 * que NÃO comece com hifen (a alternativa `^-+` falha e o motor varre posição a
 * posição), 64k caracteres levam ~3,4 s e travam a aba.
 *
 * O ataque só aparece quando a string não começa com hifen: com `-----…X` a
 * alternativa `^-+` casa no offset 0 e o regex sai de imediato. Medir com o caso
 * fácil dá falso negativo — foi o que aconteceu na primeira medição desta spec.
 */
export function trimHyphens(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === '-') start++;
  while (end > start && text[end - 1] === '-') end--;
  return text.slice(start, end);
}

/**
 * Remove barras do FIM em tempo linear.
 *
 * Mesmo remédio de `trimHyphens`, para `/\/+$/`: numa string que não TERMINE em
 * barra, o `+` retrocede a cada posição de partida e o custo vira O(n²) — medido
 * em 53ms para 8k caracteres (typescript:S5852). A entrada é `location.pathname`,
 * controlada pela URL da aba.
 */
export function trimTrailingSlashes(text: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === '/') end--;
  return text.slice(0, end);
}

export function slugify(text: string): string {
  return trimHyphens(
    text
      .normalize('NFD')
      .replaceAll(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, '-'),
  );
}
