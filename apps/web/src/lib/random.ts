// Aleatoriedade por CSPRNG (`crypto.getRandomValues`) para os usos que NÃO são
// identificador — quem precisa de id usa `generateId()` de `lib/id.ts`.
//
// POR QUE ESTE MÓDULO EXISTE E NÃO ENTROU EM `lib/id.ts`: três dos usos que ele
// atende (cor de paleta, jitter de backoff, taxa de erro da camada de mock)
// precisam de um FLOAT, não de um id. Colocá-los num módulo chamado `id`
// convidaria a "simplificar" trocando por `generateId()`, o que mudaria o
// comportamento em silêncio.
//
// Fecha os 7 `typescript:S2245` do inventário de hotspots — mas o motivo de
// fundo é uniformidade: `crypto.randomUUID()` já era a convenção do app
// (`lib/id.ts` + 7 chamadas diretas), e os `Math.random()` eram os retardatários.
// Ver `.specs/features/sonar-web-security-hotspots/`.

/**
 * Float uniforme em `[0, 1)`. Substituto direto de `Math.random()`.
 */
export function randomUnitFloat(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  // O divisor é 2**32, NÃO 2**32 - 1: com este último o sorteio de 0xFFFFFFFF
  // devolveria exatamente 1.0, e `arr[Math.floor(f * arr.length)]` estouraria o
  // índice — bug raro, difícil de reproduzir, que só aparece em produção.
  return buf[0] / 2 ** 32;
}

/**
 * Sufixo opaco de `length` caracteres hexadecimais, para compor identificador
 * legível (`upload-<token>`). NÃO é segredo: entra em chave de React e em log.
 */
export function randomToken(length = 8): string {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  crypto.getRandomValues(bytes);
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  // `slice` porque um length ímpar consome um byte a mais do que precisa.
  return hex.slice(0, length);
}
