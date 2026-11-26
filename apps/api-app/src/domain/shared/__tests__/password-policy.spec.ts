import { describe, it, expect } from 'vitest';
import { validatePassword } from '../password-policy';

/**
 * ⚠️ Os casos abaixo são os MESMOS de `apps/web/src/lib/password-strength.test.ts`,
 * menos as asserções de `strength` (que é afordância de UI e não existe aqui).
 * É assim que a divergência entre as duas políticas fica detectável: se alguém
 * afrouxar um lado, esta tabela e a de lá deixam de concordar.
 */
describe('validatePassword (política do servidor)', () => {
  it('string vazia falha em todos os critérios', () => {
    const r = validatePassword('');
    expect(r.valid).toBe(false);
    expect(r.errors).toEqual(['too_short', 'no_uppercase', 'no_number']);
  });

  it('só minúsculas com 8+ chars falha em maiúscula e número', () => {
    const r = validatePassword('abcdefgh');
    expect(r.valid).toBe(false);
    expect(r.errors).toEqual(['no_uppercase', 'no_number']);
  });

  it('falta apenas número', () => {
    const r = validatePassword('Abcdefgh');
    expect(r.valid).toBe(false);
    expect(r.errors).toEqual(['no_number']);
  });

  it('falta apenas maiúscula', () => {
    const r = validatePassword('abcdefg1');
    expect(r.valid).toBe(false);
    expect(r.errors).toEqual(['no_uppercase']);
  });

  it('curta com mistura completa ainda falha por tamanho', () => {
    const r = validatePassword('Ab1');
    expect(r.valid).toBe(false);
    expect(r.errors).toEqual(['too_short']);
  });

  it('mínimo aceitável (8 chars) passa', () => {
    const r = validatePassword('Abcdefg1');
    expect(r.valid).toBe(true);
    expect(r.errors).toEqual([]);
  });

  it('12+ chars com o mínimo passa', () => {
    const r = validatePassword('Abcdefghijk12');
    expect(r.valid).toBe(true);
    expect(r.errors).toEqual([]);
  });

  it('9 chars com símbolo passa', () => {
    const r = validatePassword('Abcdefg1!');
    expect(r.valid).toBe(true);
    expect(r.errors).toEqual([]);
  });

  // A borda do MIN_LEN é onde um off-by-one passaria despercebido nas duas pontas.
  it('7 chars reprova e 8 aprova, com o resto idêntico', () => {
    expect(validatePassword('Abcdef1').valid).toBe(false);
    expect(validatePassword('Abcdefg1').valid).toBe(true);
  });

  it('não exige símbolo — o medidor do front chama isso de "medium", e medium passa', () => {
    expect(validatePassword('Senha123').valid).toBe(true);
  });

  it('espaço conta como caractere e não invalida', () => {
    expect(validatePassword('Senha 123').valid).toBe(true);
  });

  it('acento não conta como maiúscula ASCII', () => {
    // `[A-Z]` é ASCII: 'Á' não casa. Comportamento herdado do front, fixado aqui
    // de propósito — se um dia mudar, muda nos dois.
    expect(validatePassword('árvore12').errors).toEqual(['no_uppercase']);
  });
});
