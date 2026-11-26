import { Logger } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GoogleVerificationUnavailableError, InvalidGoogleTokenError } from '../../domain/errors';
// vi.mock é hoisted acima dos imports pelo transform, então o client já recebe os mocks.
import { classifyGoogleVerifyError, GoogleAuthClient } from './google-auth.client';

// env é validado por zod e faria process.exit(1) sem um .env completo; mockamos só o
// que o client lê (GOOGLE_CLIENT_ID) para manter o teste hermético.
vi.mock('../../config/env', () => ({ env: { GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com' } }));

// Mocka o google-auth-library: nenhuma chamada de rede (JWKS) é feita nos testes.
const verifyIdToken = vi.fn();
vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    verifyIdToken = verifyIdToken;
  },
}));

function payloadTicket(payload: Record<string, unknown> | undefined) {
  return { getPayload: () => payload };
}

describe('GoogleAuthClient.verifyIdToken', () => {
  let client: InstanceType<typeof GoogleAuthClient>;

  beforeEach(() => {
    verifyIdToken.mockReset();
    client = new GoogleAuthClient();
  });

  it('retorna GoogleUserInfo para token válido com email_verified=true', async () => {
    verifyIdToken.mockResolvedValue(
      payloadTicket({
        sub: 'google-sub-123',
        email: 'user@aira.com',
        email_verified: true,
        name: 'User Aira',
        picture: 'https://pic',
        hd: 'aira.com',
      }),
    );

    const info = await client.verifyIdToken('id-token');

    expect(info).toEqual({
      sub: 'google-sub-123',
      email: 'user@aira.com',
      name: 'User Aira',
      picture: 'https://pic',
      emailVerified: true,
      hostedDomain: 'aira.com',
    });
    expect(verifyIdToken).toHaveBeenCalledWith(
      expect.objectContaining({ idToken: 'id-token' }),
    );
  });

  it('cai no email quando name ausente', async () => {
    verifyIdToken.mockResolvedValue(
      payloadTicket({ sub: 's', email: 'no-name@aira.com', email_verified: true }),
    );

    const info = await client.verifyIdToken('id-token');

    expect(info.name).toBe('no-name@aira.com');
    expect(info.picture).toBeUndefined();
    expect(info.hostedDomain).toBeUndefined();
  });

  it('lança InvalidGoogleTokenError quando verifyIdToken rejeita (aud/iss/exp/assinatura inválidos)', async () => {
    verifyIdToken.mockRejectedValue(new Error('Wrong recipient, payload audience != requiredAudience'));

    await expect(client.verifyIdToken('bad-aud-token')).rejects.toBeInstanceOf(InvalidGoogleTokenError);
  });

  it('lança InvalidGoogleTokenError quando payload é vazio', async () => {
    verifyIdToken.mockResolvedValue(payloadTicket(undefined));

    await expect(client.verifyIdToken('id-token')).rejects.toBeInstanceOf(InvalidGoogleTokenError);
  });

  it('lança InvalidGoogleTokenError quando email_verified=false', async () => {
    verifyIdToken.mockResolvedValue(
      payloadTicket({ sub: 's', email: 'unverified@aira.com', email_verified: false }),
    );

    await expect(client.verifyIdToken('id-token')).rejects.toBeInstanceOf(InvalidGoogleTokenError);
  });

  // Falha ao BAIXAR o JWKS não diz nada sobre o token: é 502, não 401. Era a causa
  // do incidente em que um id_token íntegro recebia "Token Google inválido ou expirado".
  it('lança GoogleVerificationUnavailableError quando a busca de certificados falha', async () => {
    verifyIdToken.mockRejectedValue(
      new Error('Failed to retrieve verification certificates: connect ETIMEDOUT'),
    );

    const err = await client.verifyIdToken('id-token').catch((e: unknown) => e);

    expect(err).toBeInstanceOf(GoogleVerificationUnavailableError);
    expect((err as GoogleVerificationUnavailableError).httpStatus).toBe(502);
    expect((err as GoogleVerificationUnavailableError).code).toBe('GOOGLE_VERIFICATION_UNAVAILABLE');
  });

  it('lança InvalidGoogleTokenError quando a assinatura é inválida', async () => {
    verifyIdToken.mockRejectedValue(new Error('Invalid token signature: header.payload.sig'));

    const err = await client.verifyIdToken('id-token').catch((e: unknown) => e);

    expect(err).toBeInstanceOf(InvalidGoogleTokenError);
    expect((err as InvalidGoogleTokenError).httpStatus).toBe(401);
  });

  it('lança InvalidGoogleTokenError quando o token expirou', async () => {
    verifyIdToken.mockRejectedValue(
      new Error('Token used too late, 1788459999 > 1788459318: {"email":"user@aira.com"}'),
    );

    await expect(client.verifyIdToken('id-token')).rejects.toBeInstanceOf(InvalidGoogleTokenError);
  });

  // O log é a única trilha de diagnóstico — e as mensagens da lib embutem o JWT
  // inteiro e os claims. Este teste é a trava contra logar `err.message` cru.
  it('loga o motivo classificado sem emitir o id_token', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const idToken = 'eyJhbGciOiJSUzI1NiJ9.eyJlbWFpbCI6InNlZ3JlZG8ifQ.assinatura-secreta';
    verifyIdToken.mockRejectedValue(
      new Error(`Invalid token signature: ${idToken}`),
    );

    await expect(client.verifyIdToken(idToken)).rejects.toBeInstanceOf(InvalidGoogleTokenError);

    expect(warn).toHaveBeenCalledWith({ event: 'google.verify_failed', reason: 'signature' });

    const logado = JSON.stringify(warn.mock.calls);
    expect(logado).not.toContain(idToken);
    expect(logado).not.toContain('assinatura-secreta');
    expect(logado).not.toContain('Invalid token signature');

    warn.mockRestore();
  });
});

describe('classifyGoogleVerifyError', () => {
  it.each([
    ['Failed to retrieve verification certificates: getaddrinfo ENOTFOUND', 'certs_unavailable'],
    ['Invalid token signature: abc.def.ghi', 'signature'],
    ['No pem found for envelope: {"kid":"x"}', 'signature'],
    ['Token used too late, 2 > 1: {"email":"a@b.c"}', 'expired'],
    ['Token used too early, 1 < 2: {"email":"a@b.c"}', 'clock_skew'],
    ['Wrong recipient, payload audience != requiredAudience', 'audience'],
    ['Invalid issuer, expected one of [https://accounts.google.com]', 'issuer'],
    ['Wrong number of segments in token: abc', 'malformed'],
    ['The verifyIdToken method requires an ID Token', 'malformed'],
    ['algo que a lib nunca emitiu', 'unknown'],
  ])('classifica %j como %s', (message, esperado) => {
    expect(classifyGoogleVerifyError(new Error(message))).toBe(esperado);
  });

  it('classifica como unknown o que não é Error', () => {
    expect(classifyGoogleVerifyError('string solta')).toBe('unknown');
    expect(classifyGoogleVerifyError(undefined)).toBe('unknown');
  });
});
