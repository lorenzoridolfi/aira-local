import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

/**
 * Serviço de hashing/verificação de senha usando argon2id (recomendação OWASP).
 *
 * NUNCA loga o segredo (`plain`) em texto. Os parâmetros de custo seguem o
 * default seguro da lib (não rebaixar).
 */
@Injectable()
export class PasswordService {
  /** Gera o hash argon2id de uma senha em texto puro. */
  async hash(plain: string): Promise<string> {
    return argon2.hash(plain, { type: argon2.argon2id });
  }

  /**
   * Verifica uma senha contra um hash argon2id.
   * Retorna `false` (sem lançar) quando o hash é inválido/malformado.
   */
  async verify(hash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plain);
    } catch {
      return false;
    }
  }
}
