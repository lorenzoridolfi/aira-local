import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sendMock = vi.fn();

vi.mock('@aws-sdk/client-secrets-manager', () => ({
  SecretsManagerClient: class {
    send = sendMock;
  },
  GetSecretValueCommand: class {
    constructor(public args: unknown) {}
  },
}));

import { loadSecretIntoEnv } from './secret-loader';

/**
 * Args do `GetSecretValueCommand` da n-ésima chamada de `send`. Existe porque
 * `mock.calls[n]` é `... | undefined` sob o `noUncheckedIndexedAccess` do preset:
 * a alternativa seria um `!` em cada asserção, e "chamada que não aconteceu" merece
 * falhar dizendo isso, não com um TypeError de propriedade em undefined.
 */
function commandArgs(call = 0): unknown {
  const chamada = sendMock.mock.calls[call];
  if (!chamada) {
    throw new Error(`send() não foi chamado ${call + 1} vez(es)`);
  }
  return (chamada[0] as { args: unknown }).args;
}

describe('loadSecretIntoEnv', () => {
  const ORIGINAL = { ...process.env };

  beforeEach(() => {
    sendMock.mockReset();
    process.env = { ...ORIGINAL };
    delete process.env.AWS_SECRET_ARN;
    delete process.env.AWS_SECRET_NAME;
  });
  afterEach(() => {
    process.env = { ...ORIGINAL };
  });

  it('é no-op quando AWS_SECRET_ARN não está definido', async () => {
    await loadSecretIntoEnv();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('usa AWS_SECRET_NAME quando AWS_SECRET_ARN está ausente (task def ECS)', async () => {
    process.env.AWS_SECRET_NAME = 'arn:do-ecs';
    sendMock.mockResolvedValue({ SecretString: '{}' });

    await loadSecretIntoEnv();

    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(commandArgs()).toEqual({ SecretId: 'arn:do-ecs' });
  });

  it('AWS_SECRET_ARN tem precedência sobre AWS_SECRET_NAME', async () => {
    process.env.AWS_SECRET_ARN = 'arn:do-env-local';
    process.env.AWS_SECRET_NAME = 'arn:do-ecs';
    sendMock.mockResolvedValue({ SecretString: '{}' });

    await loadSecretIntoEnv();

    expect(commandArgs()).toEqual({ SecretId: 'arn:do-env-local' });
  });

  it('popula process.env a partir do secret (só chaves ainda indefinidas)', async () => {
    process.env.AWS_SECRET_ARN = 'arn:secret';
    process.env.JA_DEFINIDA = 'mantida';
    sendMock.mockResolvedValue({
      SecretString: JSON.stringify({ NOVA: 'do-secret', JA_DEFINIDA: 'do-secret' }),
    });

    await loadSecretIntoEnv();

    expect(process.env.NOVA).toBe('do-secret');
    expect(process.env.JA_DEFINIDA).toBe('mantida'); // não sobrescreve existente
  });

  it('em dev: secret ausente (ResourceNotFound) NÃO derruba o boot', async () => {
    process.env.AWS_SECRET_ARN = 'arn:inexistente';
    process.env.NODE_ENV = 'development';
    sendMock.mockRejectedValue(Object.assign(new Error('not found'), { name: 'ResourceNotFoundException' }));

    await expect(loadSecretIntoEnv()).resolves.toBeUndefined();
  });

  it('em produção: erro ao carregar o secret é fatal (re-lança)', async () => {
    process.env.AWS_SECRET_ARN = 'arn:inexistente';
    process.env.NODE_ENV = 'production';
    sendMock.mockRejectedValue(Object.assign(new Error('not found'), { name: 'ResourceNotFoundException' }));

    await expect(loadSecretIntoEnv()).rejects.toThrow('not found');
  });

  it('em produção: AccessDenied (task role ECS sem GetSecretValue) NÃO derruba o boot', async () => {
    process.env.AWS_SECRET_ARN = 'arn:sem-permissao';
    process.env.NODE_ENV = 'production';
    sendMock.mockRejectedValue(
      Object.assign(new Error('not authorized'), { name: 'AccessDeniedException' }),
    );

    // Degrada para as vars já injetadas pelo ambiente (bloco `secrets` da task def) + defaults.
    await expect(loadSecretIntoEnv()).resolves.toBeUndefined();
  });
});
