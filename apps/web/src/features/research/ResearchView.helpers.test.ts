import { describe, it, expect } from 'vitest';
import {
  isResultadoVazio,
  entrevistaPersonaToProfile,
  resolveResearchUsers,
  resolveAttributeChips,
} from './ResearchView';
import type { EntrevistaResultado, PersonaProfile } from '@/features/users/types';
import type { AttributeChip } from '@/features/review/types';

/**
 * ARQUIVO NOVO AO LADO de `ResearchView.test.tsx`, que cobre o efeito de
 * hidratação do ReviewContext. Aqui entram as quatro funções puras exportadas —
 * elas existem justamente para serem testadas fora do componente, e cada uma é
 * uma cadeia de `??`/`?.` onde os dois lados importam.
 */

const persona = (over: Record<string, unknown> = {}) =>
  ({
    persona_id: 'p1', nome: 'Ana Souza',
    info: {
      idade: 34, genero: 'Feminino', escolaridade: 'Superior',
      classe: 'B', cidade: 'Recife', bairro: 'Boa Viagem', ocupacao: 'Designer',
    },
    ...over,
  }) as never;

describe('isResultadoVazio', () => {
  it('resultado com respostas e personas não é vazio', () => {
    expect(isResultadoVazio({ stats: { respostas: 3 }, personas: [persona()] } as never)).toBe(false);
  });

  it('zero respostas é vazio, mesmo com personas', () => {
    expect(isResultadoVazio({ stats: { respostas: 0 }, personas: [persona()] } as never)).toBe(true);
  });

  it('sem personas é vazio, mesmo com respostas', () => {
    expect(isResultadoVazio({ stats: { respostas: 5 }, personas: [] } as never)).toBe(true);
  });

  it('stats ausente conta como zero respostas', () => {
    expect(isResultadoVazio({ personas: [persona()] } as never)).toBe(true);
  });

  it('personas ausente conta como lista vazia', () => {
    expect(isResultadoVazio({ stats: { respostas: 5 } } as never)).toBe(true);
  });
});

describe('entrevistaPersonaToProfile', () => {
  it('mapeia os campos da entrevista para a ficha da persona', () => {
    const p = entrevistaPersonaToProfile(persona());
    expect(p).toMatchObject({
      id: 'p1', nome: 'Ana Souza', idade: 34, sexo: 'Feminino',
      escolaridade: 'Superior', classe: 'B', cidade: 'Recife',
      bairro: 'Boa Viagem', profissao: 'Designer',
    });
  });

  it('info incompleta cai nos neutros, sem undefined vazando para a ficha', () => {
    const p = entrevistaPersonaToProfile(persona({ info: {} }));
    expect(p.idade).toBe(0);
    expect(p.sexo).toBe('');
    expect(p.escolaridade).toBe('');
    expect(p.classe).toBe('');
    expect(p.cidade).toBe('');
    expect(p.bairro).toBe('');
    expect(p.profissao).toBe('');
  });

  it('os campos que a entrevista não traz nascem zerados e estáveis', () => {
    const p = entrevistaPersonaToProfile(persona());
    expect(p.estadoCivil).toBe('');
    expect(p.filhos).toBe(0);
    expect(p.personalidade.ocean).toEqual({
      openness: 0, conscientiousness: 0, extraversion: 0, agreeableness: 0, neuroticism: 0,
    });
    expect(p.conhecimento.pontos).toEqual([]);
  });

  it('os atributos customizados atravessam sem alteração', () => {
    const p = entrevistaPersonaToProfile(
      persona({
        atributos_demograficos: [{ nome: 'Estado civil', valor: 'Casada' }],
        atributos_firmograficos: [{ nome: 'Porte', valor: 'Média' }],
        atributos_comportamentais: [{ nome: 'Canal', valor: 'App' }],
      }),
    );
    expect(p.atributosDemograficos).toEqual([{ nome: 'Estado civil', valor: 'Casada' }]);
    expect(p.atributosFirmograficos).toEqual([{ nome: 'Porte', valor: 'Média' }]);
    expect(p.atributosComportamentais).toEqual([{ nome: 'Canal', valor: 'App' }]);
  });
});

describe('resolveResearchUsers', () => {
  const fallback = [{ id: 'mock-1', nome: 'Mock' }] as unknown as PersonaProfile[];

  it('personas reais do resultado vencem o fallback', () => {
    const data = { personas: [persona()] } as unknown as EntrevistaResultado;
    const out = resolveResearchUsers(data, fallback);
    expect(out).toHaveLength(1);
    expect(out[0]!.id).toBe('p1');
    expect(out[0]!.nome).toBe('Ana Souza');
  });

  it('lista de personas VAZIA cai no fallback', () => {
    const data = { personas: [] } as unknown as EntrevistaResultado;
    expect(resolveResearchUsers(data, fallback)).toBe(fallback);
  });

  it('sem o campo personas, cai no fallback', () => {
    expect(resolveResearchUsers({} as EntrevistaResultado, fallback)).toBe(fallback);
  });

  it('sem dado nenhum, cai no fallback', () => {
    expect(resolveResearchUsers(undefined, fallback)).toBe(fallback);
  });
});

describe('resolveAttributeChips', () => {
  const chipReal: AttributeChip[] = [{ id: 'c1', label: 'Renda' } as AttributeChip];
  const chipMock: AttributeChip[] = [{ id: 'm1', label: 'Idade' } as AttributeChip];
  const grupos = [{ id: 'g1', attributes: chipMock }, { id: 'g2' }];

  it('a amostra real do resultado vence o mock', () => {
    const data = { amostra: { attributes: chipReal } } as unknown as EntrevistaResultado;
    expect(resolveAttributeChips(data, 'g1', grupos)).toBe(chipReal);
  });

  it('amostra com lista vazia cai no mock do grupo ativo', () => {
    const data = { amostra: { attributes: [] } } as unknown as EntrevistaResultado;
    expect(resolveAttributeChips(data, 'g1', grupos)).toBe(chipMock);
  });

  it('sem amostra e sem grupo ativo, devolve lista vazia', () => {
    expect(resolveAttributeChips(undefined, undefined, grupos)).toEqual([]);
  });

  it('grupo ativo que não existe no catálogo devolve lista vazia', () => {
    expect(resolveAttributeChips(undefined, 'inexistente', grupos)).toEqual([]);
  });

  it('grupo ativo sem atributos devolve lista vazia', () => {
    expect(resolveAttributeChips(undefined, 'g2', grupos)).toEqual([]);
  });
});
