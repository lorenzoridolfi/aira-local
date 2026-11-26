/**
 * Resultado de uma tentativa de rotação de refresh token.
 * - `{ secret, userId, email }` → rotação bem-sucedida: novo secret a ser entregue ao
 *   cliente + identidade da família (usada para re-buscar o usuário e re-emitir o access).
 * - `'REUSE'`     → reuso detectado (secret apresentado != corrente): família revogada.
 * - `'NOT_FOUND'` → família ausente/expirada no Redis.
 */
export type RotateResult =
  | { secret: string; userId: string; email: string }
  | 'REUSE'
  | 'NOT_FOUND';

/**
 * Ciclo de vida do refresh token opaco por **família**, com detecção de reuso.
 *
 * O refresh é entregue ao cliente como `"<familyId>.<secret>"` (cookie `aira_rt`);
 * no Redis persiste-se apenas `sha256(secret)` (`currentHash`), nunca o secret em claro.
 * Ver design.md — "Refresh token (opaco) + registro de família no Redis".
 */
export interface IRefreshTokenStorePort {
  /**
   * Cria uma nova família e emite o primeiro refresh.
   * Grava `refresh:{familyId}` com `currentHash = sha256(secret)`, a identidade mínima
   * (`userId`/`email`) para re-emitir o access no refresh, e TTL = REFRESH_TOKEN_TTL.
   */
  issue(userId: string, email: string): Promise<{ familyId: string; secret: string }>;

  /**
   * Rotação atômica: valida o secret apresentado contra o `currentHash` corrente.
   * - igual    → gera novo secret, atualiza `currentHash`/`rotatedFrom`/`rotatedAt`
   *              preservando o TTL restante → `{ secret }`.
   * - diferente → reuso: revoga a família (DEL) → `'REUSE'`.
   * - ausente   → `'NOT_FOUND'`.
   */
  rotate(familyId: string, presentedSecret: string): Promise<RotateResult>;

  /** Revoga a família inteira (logout / reuse). */
  revokeFamily(familyId: string): Promise<void>;
}

/**
 * Registro de família persistido em `refresh:{familyId}` (JSON).
 * Exposto para reuso em testes; não vaza o secret em claro.
 */
export interface RefreshFamilyRecord {
  userId: string;
  email: string;
  currentHash: string;
  rotatedFrom: string | null;
  createdAt: number;
  rotatedAt: number;
}
