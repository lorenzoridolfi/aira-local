import { describe, it, expect } from 'vitest';
import { slugify, trimHyphens } from './slugify';

describe('trimHyphens', () => {
  it.each([
    ['--abc--', 'abc'],
    ['-a-', 'a'],
    ['abc', 'abc'],
    ['---', ''],
    ['', ''],
    ['a--b', 'a--b'],
    ['----a----b----', 'a----b'],
  ])('%j → %j', (entrada, esperado) => {
    expect(trimHyphens(entrada)).toBe(esperado);
  });

  // Guarda de regressão do typescript:S5852. A implementação anterior era
  // `/^-+|-+$/g`, quadrática: numa entrada que NÃO comece com hífen o motor varre
  // posição a posição, e 256k caracteres levavam ~55 s (medido). Se alguém voltar
  // a resolver isto com regex, este teste estoura em vez de deixar passar.
  it('é linear na entrada que fazia a regex retroceder', () => {
    const hostil = `X${'-'.repeat(256_000)}X`;
    const inicio = performance.now();
    const saida = trimHyphens(hostil);
    const decorrido = performance.now() - inicio;

    expect(saida).toBe(hostil); // nenhuma ponta é hífen ⇒ devolve intacto
    expect(decorrido).toBeLessThan(100);
  });
});

describe('slugify', () => {
  it('converte texto simples para kebab-case', () => {
    expect(slugify('Análise de Mercado')).toBe('analise-de-mercado');
  });

  it('remove acentos e caracteres especiais', () => {
    expect(slugify('Jornada CX — São Paulo')).toBe('jornada-cx-sao-paulo');
  });

  it('remove hífens extras nas bordas', () => {
    expect(slugify('  hello world  ')).toBe('hello-world');
  });

  it('colapsa múltiplos separadores em um único hífen', () => {
    expect(slugify('a   b///c')).toBe('a-b-c');
  });

  it('retorna string vazia para input vazio', () => {
    expect(slugify('')).toBe('');
  });

  it('lida com números', () => {
    expect(slugify('Q2 2026')).toBe('q2-2026');
  });
});
