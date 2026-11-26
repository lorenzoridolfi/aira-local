import { Injectable, Logger } from '@nestjs/common';
import { OAuth2Client, type TokenPayload } from 'google-auth-library';
import { env } from '../../config/env';
import { GoogleVerificationUnavailableError, InvalidGoogleTokenError } from '../../domain/errors';
import type { IGoogleAuthPort, GoogleUserInfo } from '../../domain/ports/google-auth.port';

/**
 * Motivo classificado de uma falha de verificação. Conjunto FECHADO: é o único
 * dado da falha que vai para o log.
 *
 * Por que um rótulo e não a mensagem: as mensagens da google-auth-library embutem
 * o material sensível — `'Invalid token signature: ' + jwt` e `'Wrong number of
 * segments in token: ' + jwt` carregam o id_token INTEIRO, e as de janela temporal
 * carregam `JSON.stringify(payload)` com e-mail, `sub` e `hd`. Logar `err.message`
 * cru transformaria o log do api-auth num vazamento de credencial.
 */
export type GoogleVerifyFailureReason =
  | 'certs_unavailable'
  | 'signature'
  | 'expired'
  | 'clock_skew'
  | 'audience'
  | 'issuer'
  | 'malformed'
  | 'unknown'
  // Não vem do classificador: o token é válido, mas o Google marcou o e-mail
  // como não verificado. Rotulado aqui para manter o conjunto de logs fechado.
  | 'email_unverified';

/** Prefixo com que a lib marca falha ao BAIXAR o JWKS (oauth2client.js:609,:664). */
const CERTS_UNAVAILABLE_PREFIX = 'Failed to retrieve verification certificates:';

/**
 * Trechos estáveis das mensagens da google-auth-library@10 (build/src/auth/oauth2client.js).
 * Ordem importa apenas por especificidade; nenhum trecho contém dado do token.
 */
const REASON_MARKERS: ReadonlyArray<readonly [string, GoogleVerifyFailureReason]> = [
  [CERTS_UNAVAILABLE_PREFIX, 'certs_unavailable'],
  ['Invalid token signature', 'signature'],
  ['No pem found for envelope', 'signature'],
  ['Token used too late', 'expired'],
  ['Token used too early', 'clock_skew'],
  ['Wrong recipient, payload audience', 'audience'],
  ['Invalid issuer', 'issuer'],
  ['Wrong number of segments in token', 'malformed'],
  ['Expiration time too far in future', 'malformed'],
  ['No issue time in token', 'malformed'],
  ['No expiration time in token', 'malformed'],
  ['iat field using invalid format', 'malformed'],
  ['exp field using invalid format', 'malformed'],
  ['requires an ID Token', 'malformed'],
];

/**
 * Classifica a rejeição do `verifyIdToken` em um rótulo do conjunto fechado.
 * Função pura e exportada para ser testável sem mock de rede.
 *
 * `certs_unavailable` é a única categoria que NÃO é culpa do token: significa que
 * o JWKS do Google não pôde ser baixado, então o token sequer chegou a ser avaliado.
 */
export function classifyGoogleVerifyError(err: unknown): GoogleVerifyFailureReason {
  const message = err instanceof Error ? err.message : '';
  for (const [marker, reason] of REASON_MARKERS) {
    if (message.includes(marker)) return reason;
  }
  return 'unknown';
}

@Injectable()
export class GoogleAuthClient implements IGoogleAuthPort {
  private readonly logger = new Logger(GoogleAuthClient.name);

  // Cliente sem segredo: usado apenas para verificar ID tokens (busca/cacheia o JWKS do Google).
  private readonly client = new OAuth2Client(env.GOOGLE_CLIENT_ID);

  async verifyIdToken(idToken: string): Promise<GoogleUserInfo> {
    let payload: TokenPayload | undefined;

    try {
      // verifyIdToken faz DUAS coisas: baixa o JWKS do Google (I/O externo) e só
      // então valida assinatura, aud, iss e exp. Falha na primeira etapa não diz
      // nada sobre o token — por isso classificamos antes de escolher o erro.
      const ticket = await this.client.verifyIdToken({ idToken, audience: env.GOOGLE_CLIENT_ID });
      payload = ticket.getPayload();
    } catch (err) {
      const reason = classifyGoogleVerifyError(err);

      // Só o rótulo: nunca a mensagem, o id_token ou claims. Ver GoogleVerifyFailureReason.
      this.logger.warn({ event: 'google.verify_failed', reason });

      if (reason === 'certs_unavailable') {
        throw new GoogleVerificationUnavailableError(
          'Não foi possível verificar o token do Google no momento',
        );
      }
      throw new InvalidGoogleTokenError('Token Google inválido ou expirado');
    }

    if (!payload) {
      this.logger.warn({ event: 'google.verify_failed', reason: 'malformed' });
      throw new InvalidGoogleTokenError('Token Google inválido ou expirado');
    }

    if (payload.email_verified !== true) {
      this.logger.warn({ event: 'google.verify_failed', reason: 'email_unverified' });
      throw new InvalidGoogleTokenError('E-mail Google não verificado');
    }

    return {
      sub: payload.sub,
      email: payload.email as string,
      name: (payload.name ?? payload.email) as string,
      picture: payload.picture,
      emailVerified: payload.email_verified,
      hostedDomain: payload.hd,
    };
  }
}
