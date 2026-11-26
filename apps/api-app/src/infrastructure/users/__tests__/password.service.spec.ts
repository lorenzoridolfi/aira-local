import { describe, it, expect, beforeAll } from 'vitest';
import { PasswordService } from '../password.service';

describe('PasswordService (argon2id)', () => {
  const service = new PasswordService();
  const plain = 'S3nh@-correta!';

  let hash: string;

  beforeAll(async () => {
    hash = await service.hash(plain);
  });

  it('hash deve ser diferente do texto puro e usar o formato argon2id', () => {
    expect(hash).not.toBe(plain);
    expect(hash).toMatch(/^\$argon2id\$/);
  });

  it('verify retorna true para a senha correta', async () => {
    await expect(service.verify(hash, plain)).resolves.toBe(true);
  });

  it('verify retorna false para a senha errada', async () => {
    await expect(service.verify(hash, 'senha-errada')).resolves.toBe(false);
  });

  it('verify retorna false (sem lançar) para hash malformado', async () => {
    await expect(service.verify('nao-eh-um-hash', plain)).resolves.toBe(false);
  });
});
