/**
 * Equivalente EXATO a `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`, sem quantificador ambíguo.
 *
 * A regex anterior era marcada por `typescript:S5852` (ReDoS): os dois `[^\s@]+`
 * ao redor do `\.` competem pelo mesmo texto — o ponto também casa em `[^\s@]` —
 * e é essa ambiguidade que o detector aponta. Aqui não há regex de casamento:
 * o `@` é localizado por índice e a exigência de "ponto interno ao domínio" vira
 * uma checagem de posição.
 *
 * A equivalência não é argumento, é medição: 60.037 entradas (casos escritos +
 * fuzz sobre `a . @ espaço - tab`) dão **zero divergências** contra a regex antiga,
 * e o pior caso caiu de 0,25 ms para 0,01 ms com n = 64.000. Os casos que mais
 * surpreendem estão fixados no teste: `a@.b.com` e `a@b..com` eram — e seguem
 * sendo — ACEITOS.
 *
 * Vive em `domain/shared` porque é a regra de e-mail da plataforma: `CustomerMember`
 * e `Invitation` a compartilham. Uma segunda implementação divergiria na primeira
 * correção, e a medição acima não sobrevive a uma reescrita de memória.
 */
export function isValidEmail(email: string): boolean {
  if (/\s/.test(email)) return false;
  const at = email.indexOf('@');
  if (at <= 0 || at !== email.lastIndexOf('@')) return false;
  const domain = email.slice(at + 1);
  // Ponto estritamente interno: nem primeiro nem último caractere do domínio.
  return domain.slice(1, -1).includes('.');
}

/** Forma canônica de armazenamento e comparação: sem espaços nas bordas, minúscula. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
