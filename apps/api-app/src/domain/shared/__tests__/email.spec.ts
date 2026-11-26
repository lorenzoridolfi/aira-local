import { describe, it, expect } from 'vitest';
import { isValidEmail, normalizeEmail } from '../email';

/**
 * Contrato de equivalência com a regex antiga `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`,
 * conferido em 60.037 entradas (casos escritos + fuzz) com ZERO divergências
 * — ver o JSDoc de `isValidEmail`.
 *
 * A tabela é a MESMA de `customer-member.entity.spec.ts`, que a exercita através
 * de `CustomerMember.create()`. Aqui ela bate na função direto: a entidade prova
 * que continua ligada à regra, este arquivo prova a regra em si. Os dois últimos
 * aceitos são contraintuitivos DE PROPÓSITO — a regex antiga os aceitava, e
 * preservar isso é o ponto.
 */
describe('isValidEmail', () => {
  it.each([
    'joao@example.com',
    'a@b.co',
    'x.y@z.com',
    'user+tag@sub.domain.org',
    'UPPER@EXAMPLE.COM',
    'joao@exemplo.com.br',
    "o'brien@mail.com",
    '123@456.789',
    'a@b.c.d.e',
    'a@.b.com',
    'a@b..com',
  ])('aceita %s', (email) => {
    expect(isValidEmail(email)).toBe(true);
  });

  it.each([
    'invalido',
    '',
    'sem@dominio',
    '@dominio.com',
    'joao@',
    'joao@.com',
    'joao@com.',
    'a b@c.com',
    'a@b c.com',
    'a@@b.com',
    'a@b@c.com',
    'a@b.com ',
    ' a@b.com',
    'a@b.',
    '@',
  ])('rejeita %s', (email) => {
    expect(isValidEmail(email)).toBe(false);
  });

  it('rejeita qualquer espaço em branco, inclusive tab e quebra de linha', () => {
    expect(isValidEmail('a\t@b.com')).toBe(false);
    expect(isValidEmail('a@b.com\n')).toBe(false);
  });

  // Complexidade linear: sem quantificador ambíguo, uma entrada patológica para a
  // regex antiga não tem custo aqui. 64.000 chars resolvem na casa dos microssegundos.
  it('não degrada com entrada longa (a defesa contra ReDoS)', () => {
    const patologico = `${'a'.repeat(64_000)}@`;
    const inicio = performance.now();
    expect(isValidEmail(patologico)).toBe(false);
    expect(performance.now() - inicio).toBeLessThan(50);
  });
});

describe('normalizeEmail', () => {
  it('apara as bordas e baixa a caixa', () => {
    expect(normalizeEmail('  Joao@Example.COM  ')).toBe('joao@example.com');
  });

  it('é idempotente', () => {
    const uma = normalizeEmail(' A@B.com ');
    expect(normalizeEmail(uma)).toBe(uma);
  });
});
