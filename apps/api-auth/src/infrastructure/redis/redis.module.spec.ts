import { describe, expect, it, vi } from 'vitest';
import { attachRedisLogging } from './redis.module';

type Handler = (...args: unknown[]) => void;

function makeFakeClient() {
  const handlers = new Map<string, Handler>();
  const client = {
    on: vi.fn((event: string, cb: Handler) => {
      handlers.set(event, cb);
      return client;
    }),
  };
  return {
    client,
    emit: (event: string, ...args: unknown[]) => handlers.get(event)?.(...args),
  };
}

function makeLogger() {
  return {
    info: vi.fn(),
    error: vi.fn(),
  } as unknown as Parameters<typeof attachRedisLogging>[1] & {
    info: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };
}

describe('attachRedisLogging', () => {
  it('registra os listeners ready/error e retorna o mesmo client', () => {
    const { client } = makeFakeClient();
    const logger = makeLogger();

    const result = attachRedisLogging(client, logger);

    expect(result).toBe(client);
    expect(client.on).toHaveBeenCalledWith('ready', expect.any(Function));
    expect(client.on).toHaveBeenCalledWith('error', expect.any(Function));
  });

  it('no evento ready loga info com event=redis_connected', () => {
    const { client, emit } = makeFakeClient();
    const logger = makeLogger();
    attachRedisLogging(client, logger);

    emit('ready');

    expect(logger.info).toHaveBeenCalledOnce();
    expect(logger.info).toHaveBeenCalledWith(
      { event: 'redis_connected' },
      'Redis connection ready',
    );
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('no evento error loga error com event=redis_error e a mensagem, sem derrubar', () => {
    const { client, emit } = makeFakeClient();
    const logger = makeLogger();
    attachRedisLogging(client, logger);

    expect(() => emit('error', new Error('ECONNREFUSED 127.0.0.1:6379'))).not.toThrow();

    expect(logger.error).toHaveBeenCalledOnce();
    expect(logger.error).toHaveBeenCalledWith(
      { event: 'redis_error', err: 'ECONNREFUSED 127.0.0.1:6379' },
      'Redis connection error',
    );
  });

  it('não loga a REDIS_URL no payload de nenhum evento', () => {
    const { client, emit } = makeFakeClient();
    const logger = makeLogger();
    attachRedisLogging(client, logger);

    emit('ready');
    emit('error', new Error('boom'));

    const allArgs = JSON.stringify([
      ...logger.info.mock.calls,
      ...logger.error.mock.calls,
    ]);
    expect(allArgs).not.toContain('redis://');
    expect(allArgs).not.toContain('6379');
  });
});
