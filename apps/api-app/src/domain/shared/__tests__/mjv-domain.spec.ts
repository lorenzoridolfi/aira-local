import { describe, it, expect } from 'vitest';
import { isMjvEmail } from '../mjv-domain';

describe('isMjvEmail', () => {
  it('retorna true para @mjv.com.br', () => {
    expect(isMjvEmail('user@mjv.com.br')).toBe(true);
  });

  it('é case-insensitive no domínio', () => {
    expect(isMjvEmail('user@MJV.COM.BR')).toBe(true);
    expect(isMjvEmail('user@Mjv.Com.Br')).toBe(true);
  });

  it('retorna false para outros domínios', () => {
    expect(isMjvEmail('user@gmail.com')).toBe(false);
    expect(isMjvEmail('user@empresa.com.br')).toBe(false);
  });

  it('retorna false para subdomínio de mjv.com.br', () => {
    expect(isMjvEmail('user@sub.mjv.com.br')).toBe(false);
  });

  it('retorna false quando não há @', () => {
    expect(isMjvEmail('semdominio')).toBe(false);
  });
});
