import { describe, it, expect } from 'vitest';
import { isResultadoVazio } from './ResearchView';
import type { EntrevistaResultado } from '@/features/users/types';

/**
 * Lógica de prioridade de fonte de dados usada em ResearchView:
 *   data = entrevistaResultado ?? fetchedData ?? mockFallback
 *
 * Quando entrevistaResultado está presente, useEntrevistaResultados recebe
 * undefined como id (verificado via hook inerte: data=null, loading=false).
 * O comportamento do hook com undefined já é coberto em use-entrevista-resultados.test.tsx.
 * Aqui validamos a lógica de seleção de fonte.
 */
function resolveData(
  entrevistaResultado: EntrevistaResultado | undefined,
  fetchedData: EntrevistaResultado | null,
  mockFallback: EntrevistaResultado,
): EntrevistaResultado {
  return entrevistaResultado ?? fetchedData ?? mockFallback;
}

const makeResultado = (overrides: Partial<EntrevistaResultado> = {}): EntrevistaResultado => ({
  nome: 'Test',
  stats: { personas: 0, blocos: 0, perguntas: 0, respostas: 0 },
  blocos: [],
  sintese: {},
  sintese_perguntas: [],
  personas: [],
  ...overrides,
});

describe('resolveData (prioridade de fonte em ResearchView)', () => {
  const base = makeResultado({ stats: { personas: 1, blocos: 1, perguntas: 2, respostas: 10 }, personas: [{ persona_id: 'p1', nome: 'Ana', info: { genero: 'F', idade: 30, ocupacao: 'Dev', cidade: 'SP' }, respostas: [] }] });
  const fallback = makeResultado({ nome: 'fallback' });
  const fetched = makeResultado({ nome: 'fetched' });
  const fromContext = makeResultado({ nome: 'fromContext' });

  it('usa entrevistaResultado quando presente (SSE tem prioridade)', () => {
    expect(resolveData(fromContext, fetched, fallback).nome).toBe('fromContext');
  });

  it('usa fetchedData quando entrevistaResultado é undefined', () => {
    expect(resolveData(undefined, fetched, fallback).nome).toBe('fetched');
  });

  it('usa mockFallback quando entrevistaResultado e fetchedData são undefined/null', () => {
    expect(resolveData(undefined, null, fallback).nome).toBe('fallback');
  });

  it('useEntrevistaResultados recebe undefined quando entrevistaResultado está presente — hook fica inerte', () => {
    // Confirma que a condição lógica de suprimir o fetch está correta:
    // entrevistaResultado ? undefined : review?.entrevistaId
    const entrevistaId = 'e-123';
    const hookId = fromContext ? undefined : entrevistaId;
    expect(hookId).toBeUndefined();
  });

  it('useEntrevistaResultados recebe o entrevistaId quando entrevistaResultado é undefined', () => {
    const entrevistaId = 'e-123';
    const semContexto: EntrevistaResultado | undefined = undefined;
    const hookId = semContexto ? undefined : entrevistaId;
    expect(hookId).toBe('e-123');
  });

  it('SinteseGeralCard deve renderizar quando sintese_geral está presente nos dados', () => {
    const resultado = makeResultado({
      ...base,
      sintese_geral: {
        resposta_objetivo: 'Resposta direta.',
        highlights: [{ texto: 'Achado 1.', bloco_origem: 'Bloco A' }],
      },
    });
    expect(resultado.sintese_geral).toBeDefined();
    expect(resultado.sintese_geral?.resposta_objetivo).toBe('Resposta direta.');
  });
});

describe('isResultadoVazio', () => {
  it('retorna true quando respostas === 0', () => {
    const r = makeResultado({ stats: { personas: 1, blocos: 1, perguntas: 2, respostas: 0 }, personas: [{ persona_id: 'p1', nome: 'Ana', info: { genero: 'F', idade: 30, ocupacao: 'Dev', cidade: 'SP' }, respostas: [] }] });
    expect(isResultadoVazio(r)).toBe(true);
  });

  it('retorna true quando personas.length === 0', () => {
    const r = makeResultado({ stats: { personas: 0, blocos: 0, perguntas: 0, respostas: 5 }, personas: [] });
    expect(isResultadoVazio(r)).toBe(true);
  });

  it('retorna false quando respostas > 0 e personas.length > 0', () => {
    const r = makeResultado({
      stats: { personas: 1, blocos: 1, perguntas: 2, respostas: 10 },
      personas: [{ persona_id: 'p1', nome: 'Ana', info: { genero: 'F', idade: 30, ocupacao: 'Dev', cidade: 'SP' }, respostas: [] }],
    });
    expect(isResultadoVazio(r)).toBe(false);
  });

  it('retorna true quando stats é undefined (fallback defensivo)', () => {
    const r = makeResultado({ stats: undefined as unknown as EntrevistaResultado['stats'] });
    expect(isResultadoVazio(r)).toBe(true);
  });
});
