import crypto from 'node:crypto';

/**
 * Token de aceite: gerado uma vez, entregue por e-mail, nunca persistido em claro.
 *
 * O par (gerar, hash) vive junto de propósito — separá-los abriria espaço para
 * alguém gravar o token em claro num lado e comparar hash no outro.
 */

/** 32 bytes de aleatoriedade criptográfica em base64url (43 chars, sem padding). */
export function gerarToken(): string {
  // `randomBytes`, não `Math.random` nem `randomUUID`: são 256 bits opacos.
  // Um UUID v4 teria 122 bits de entropia e formato reconhecível — dá para
  // enumerar variantes e dá para identificar que é um UUID só de olhar.
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * SHA-256 hex do token.
 *
 * Determinístico, e NÃO argon2, apesar de o `PasswordService` estar à mão.
 * Um KDF lento existe para encarecer ataque de dicionário sobre entropia baixa
 * — aqui não há dicionário a percorrer, porque o segredo não foi escolhido por
 * uma pessoa: são 256 bits de `randomBytes`. E o custo seria concreto: com
 * argon2 não há hash determinístico para indexar, então validar um token
 * exigiria varrer as linhas e verificar uma a uma. SHA-256 mantém a validação
 * em uma query indexada por `token_hash @unique`.
 *
 * A comparação acontece no `WHERE` do Postgres, por igualdade de hash — não há
 * comparação de strings em memória, então não há janela de timing attack a
 * mitigar no nível da aplicação.
 */
export function hashToken(plain: string): string {
  return crypto.createHash('sha256').update(plain).digest('hex');
}
