import { describe, expect, it } from 'vitest';
import { pgPoolOptions } from '../pg-pool-options';

describe('pgPoolOptions', () => {
  it('liga SSL para host remoto (RDS recusa conexão sem TLS)', () => {
    const url = 'postgresql://u:p@airadb.xxx.us-east-1.rds.amazonaws.com:5432/airadb';
    expect(pgPoolOptions(url)).toEqual({ connectionString: url, ssl: { rejectUnauthorized: false } });
  });

  it.each([
    'postgresql://aira:aira@localhost:5432/aira_app',
    'postgresql://aira:aira@127.0.0.1:5432/aira_app',
    'postgresql://aira:aira@host.docker.internal:5432/aira_app',
  ])('não liga SSL para host local: %s', (url) => {
    expect(pgPoolOptions(url)).toEqual({ connectionString: url });
  });
});
