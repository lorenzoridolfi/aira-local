/**
 * Validação de e-mail para campos de formulário — forma, não existência.
 *
 * Sem regex de propósito. Os padrões que estavam espalhados pela UI
 * (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`, `/.+@.+\..+/`) são ReDoS (S5852): os grupos
 * ao redor do ponto se sobrepõem, então uma entrada longa sem ponto no domínio
 * faz o motor retroceder em O(n²). Aqui a varredura é linear e o critério fica
 * explícito, que também é mais fácil de ajustar do que uma regex.
 *
 * Critério deliberadamente frouxo (um @, domínio com ponto no meio): validar
 * e-mail a fundo por sintaxe é impossível na prática, e o que confirma o
 * endereço é o envio.
 */
export function isEmail(value: string): boolean {
  const email = value.trim();
  const at = email.indexOf("@");
  // Precisa de exatamente um @, com conteúdo dos dois lados.
  if (at <= 0 || at !== email.lastIndexOf("@") || at === email.length - 1) return false;

  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  // Domínio precisa de um ponto que não abra nem feche o rótulo (a.b, não .b/a.).
  if (dot <= 0 || dot === domain.length - 1) return false;

  return !hasWhitespace(email);
}

function hasWhitespace(text: string): boolean {
  for (const char of text) {
    if (char === " " || char === "\t" || char === "\n" || char === "\r") return true;
  }
  return false;
}
