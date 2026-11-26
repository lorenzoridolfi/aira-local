import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { sendMock, warnMock, infoMock } = vi.hoisted(() => ({
  sendMock: vi.fn(),
  warnMock: vi.fn(),
  infoMock: vi.fn(),
}));

vi.mock('pino', () => ({
  default: vi.fn(() => ({ warn: warnMock, info: infoMock })),
}));

vi.mock('@aws-sdk/client-secrets-manager', () => ({
  SecretsManagerClient: class {
    send = sendMock;
  },
  GetSecretValueCommand: class {
    constructor(public args: unknown) {}
  },
}));

import { loadSecretIntoEnv } from './secret-loader.js';

describe('loadSecretIntoEnv (gateway)', () => {
  const ORIGINAL = { ...process.env };

  beforeEach(() => {
    sendMock.mockReset();
    warnMock.mockReset();
    infoMock.mockReset();
    process.env = { ...ORIGINAL };
    delete process.env.AWS_SECRET_ARN;
    delete process.env.AWS_SECRET_NAME;
  });
  afterEach(() => {
    process.env = { ...ORIGINAL };
  });

  it('emite warn e retorna Set vazio quando AWS_SECRET_ARN e AWS_SECRET_NAME ausentes', async () => {
    const injected = await loadSecretIntoEnv();
    expect(sendMock).not.toHaveBeenCalled();
    expect(warnMock).toHaveBeenCalledOnce();
    expect(warnMock.mock.calls[0]?.[0]).toMatchObject({ context: 'SecretLoader' });
    expect(injected).toBeInstanceOf(Set);
    expect(injected.size).toBe(0);
  });

  it('usa AWS_SECRET_NAME quando AWS_SECRET_ARN está ausente (task def ECS)', async () => {
    process.env.AWS_SECRET_NAME = 'arn:do-ecs';
    sendMock.mockResolvedValue({ SecretString: '{}' });

    await loadSecretIntoEnv();

    expect(sendMock).toHaveBeenCalledTimes(1);
    const command = sendMock.mock.calls[0]?.[0] as { args: unknown };
    expect(command.args).toEqual({ SecretId: 'arn:do-ecs' });
  });

  it('AWS_SECRET_ARN tem precedência sobre AWS_SECRET_NAME', async () => {
    process.env.AWS_SECRET_ARN = 'arn:do-env-local';
    process.env.AWS_SECRET_NAME = 'arn:do-ecs';
    sendMock.mockResolvedValue({ SecretString: '{}' });

    await loadSecretIntoEnv();

    const command = sendMock.mock.calls[0]?.[0] as { args: unknown };
    expect(command.args).toEqual({ SecretId: 'arn:do-env-local' });
  });

  it('popula process.env a partir do secret (só chaves ainda indefinidas)', async () => {
    process.env.AWS_SECRET_ARN = 'arn:secret';
    process.env.JA_DEFINIDA = 'mantida';
    sendMock.mockResolvedValue({
      SecretString: JSON.stringify({ NOVA: 'do-secret', JA_DEFINIDA: 'do-secret' }),
    });

    const injected = await loadSecretIntoEnv();

    expect(process.env.NOVA).toBe('do-secret');
    expect(process.env.JA_DEFINIDA).toBe('mantida');
    expect(injected).toBeInstanceOf(Set);
    expect(injected.has('NOVA')).toBe(true);
    expect(injected.has('JA_DEFINIDA')).toBe(false);
    expect(infoMock).toHaveBeenCalledTimes(2);
    const successLog = infoMock.mock.calls[1]?.[0] as Record<string, unknown>;
    expect(successLog).toMatchObject({ totalVars: 2, injectedCount: 1, skippedCount: 1 });
  });

  it('em dev: secret ausente (ResourceNotFound) NÃO derruba o boot', async () => {
    process.env.AWS_SECRET_ARN = 'arn:inexistente';
    process.env.NODE_ENV = 'development';
    sendMock.mockRejectedValue(Object.assign(new Error('not found'), { name: 'ResourceNotFoundException' }));

    const injected = await loadSecretIntoEnv();
    expect(injected).toBeInstanceOf(Set);
    expect(injected.size).toBe(0);
    expect(warnMock).toHaveBeenCalledOnce();
  });

  it('retorna Set com chaves injetadas — permite classificar origem secret vs environment', async () => {
    process.env.AWS_SECRET_ARN = 'arn:secret';
    process.env.URL_JA_PRESENTE = 'http://env-value';
    sendMock.mockResolvedValue({
      SecretString: JSON.stringify({
        URL_DO_SECRET: 'http://secret-value',
        URL_JA_PRESENTE: 'http://secret-sobrescreveria',
      }),
    });

    const injected = await loadSecretIntoEnv();

    expect(process.env.URL_DO_SECRET).toBe('http://secret-value');
    expect(process.env.URL_JA_PRESENTE).toBe('http://env-value');
    // origem 'secret': chave injetada pelo loader
    expect(injected.has('URL_DO_SECRET')).toBe(true);
    // origem 'environment': chave já existia, secret foi ignorado (skipped)
    expect(injected.has('URL_JA_PRESENTE')).toBe(false);
  });

  it('em produção: erro ao carregar o secret é fatal (re-lança)', async () => {
    process.env.AWS_SECRET_ARN = 'arn:inexistente';
    process.env.NODE_ENV = 'production';
    sendMock.mockRejectedValue(Object.assign(new Error('not found'), { name: 'ResourceNotFoundException' }));

    await expect(loadSecretIntoEnv()).rejects.toThrow('not found');
  });
});
