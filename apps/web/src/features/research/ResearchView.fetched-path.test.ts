import { describe, it, expect } from 'vitest';
import {
  resolveAttributeChips,
  resolveResearchUsers,
  entrevistaPersonaToProfile,
} from './ResearchView';
import type { EntrevistaResultado, PersonaProfile } from '@/features/users/types';
import type { AttributeChip } from '@/features/review/types';

/**
 * Cobre o caminho de acesso direto por URL / reload: `data` vem do GET /resultados
 * (fetchedData), SEM contexto SSE. As derivações de UI devem usar `data` real,
 * caindo no mock só quando não há resultado real. Bug original (spec
 * research-dados-reais-acesso-direto, RAD-01..08): liam só do contexto SSE.
 */

const chip = (over: Partial<AttributeChip> = {}): AttributeChip => ({
  id: 'sexo',
  label: 'Gênero',
  value: 'Feminino (60%), Masculino (40%)',
  type: 'list',
  category: 'demographic',
  source: 'schema',
  ...over,
});

const makeResultado = (over: Partial<EntrevistaResultado> = {}): EntrevistaResultado => ({
  nome: 'Pesquisa real',
  stats: { personas: 2, blocos: 1, perguntas: 2, respostas: 10 },
  blocos: [],
  sintese: {},
  sintese_perguntas: [],
  personas: [],
  ...over,
});

const mockUsers: PersonaProfile[] = [
  { id: 'mock-1', nome: 'Mock User' } as PersonaProfile,
];

const mockGroups = [
  { id: 'grupo-real', attributes: [chip({ id: 'mock-chip' })] },
];

describe('resolveAttributeChips (RAD-01, RAD-02, RAD-04)', () => {
  it('usa data.amostra.attributes quando presente (caminho fetched, sem SSE)', () => {
    const data = makeResultado({
      amostra: { total: 2, attributes: [chip(), chip({ id: 'idade', label: 'Faixa etária' })] },
    });
    const out = resolveAttributeChips(data, 'grupo-real', mockGroups);
    expect(out).toHaveLength(2);
    expect(out.map((c) => c.id)).toEqual(['sexo', 'idade']);
  });

  it('cai no mock por grupo ativo quando não há amostra', () => {
    const data = makeResultado(); // sem amostra
    const out = resolveAttributeChips(data, 'grupo-real', mockGroups);
    expect(out.map((c) => c.id)).toEqual(['mock-chip']);
  });

  it('retorna [] quando não há amostra nem activeClusterId', () => {
    expect(resolveAttributeChips(makeResultado(), undefined, mockGroups)).toEqual([]);
  });

  it('retorna [] quando o grupo ativo não existe no mock', () => {
    expect(resolveAttributeChips(makeResultado(), 'inexistente', mockGroups)).toEqual([]);
  });

  it('amostra com attributes vazio cai no fallback (não trava em lista vazia)', () => {
    const data = makeResultado({ amostra: { total: 0, attributes: [] } });
    expect(resolveAttributeChips(data, 'grupo-real', mockGroups).map((c) => c.id)).toEqual(['mock-chip']);
  });
});

describe('resolveResearchUsers (RAD-05, RAD-07)', () => {
  it('mapeia data.personas reais para PersonaProfile (caminho fetched)', () => {
    const data = makeResultado({
      personas: [
        { persona_id: 'p1', nome: 'Ana Lima', info: { genero: 'Feminino', idade: 30, ocupacao: 'Dev', cidade: 'SP', escolaridade: 'Superior', classe: 'B' }, respostas: [] },
        { persona_id: 'p2', nome: 'João Souza', info: { genero: 'Masculino', idade: 45, ocupacao: 'Mecânico', cidade: 'RJ' }, respostas: [] },
      ],
    });
    const out = resolveResearchUsers(data, mockUsers);
    expect(out).toHaveLength(2);
    expect(out[0].id).toBe('p1');
    expect(out[0].nome).toBe('Ana Lima');
    expect(out[0].sexo).toBe('Feminino');
    expect(out[0].escolaridade).toBe('Superior');
  });

  it('usa o fallback mock quando não há personas reais', () => {
    expect(resolveResearchUsers(makeResultado({ personas: [] }), mockUsers)).toBe(mockUsers);
  });

  it('usa o fallback mock quando data é undefined', () => {
    expect(resolveResearchUsers(undefined, mockUsers)).toBe(mockUsers);
  });
});

describe('entrevistaPersonaToProfile (RAD-06)', () => {
  it('mapeia genero→sexo, idade, escolaridade, classe, ocupacao→profissao', () => {
    const p = entrevistaPersonaToProfile({
      persona_id: 'p1', nome: 'Ana Lima',
      info: { genero: 'Feminino', idade: 30, ocupacao: 'Dev', escolaridade: 'Superior', classe: 'B', cidade: 'SP' },
      respostas: [],
    });
    expect(p).toMatchObject({ id: 'p1', nome: 'Ana Lima', sexo: 'Feminino', idade: 30, escolaridade: 'Superior', classe: 'B', profissao: 'Dev', cidade: 'SP' });
  });

  it('campos sem origem no backend degradam para vazio/0 (badges gateados não renderizam)', () => {
    const p = entrevistaPersonaToProfile({
      persona_id: 'p2', nome: 'João',
      info: { genero: '', idade: 0, ocupacao: '', cidade: '' },
      respostas: [],
    });
    expect(p.sexo).toBe('');
    expect(p.escolaridade).toBe('');
    expect(p.classe).toBe('');
    expect(p.estadoCivil).toBe('');
    expect(p.idade).toBe(0);
    expect(p.filhos).toBe(0);
  });
});
