import { describe, it, expect } from 'vitest';
import { legacyNamesFor, resolveFlagWithLegacy } from './feature-flag-alias';

/** Lookup a partir de um mapa plano, como o que o backend devolve. */
const from = (mapa: Record<string, boolean>) => (nome: string) => mapa[nome];

describe('legacyNamesFor', () => {
  it('lista os três nomes com que a área de Personas já foi gravada', () => {
    expect(legacyNamesFor('personas_sinteticas')).toEqual([
      'Personas',
      'Pesquisa Quali',
      'pesquisa_quali',
    ]);
  });

  it('tool sem histórico não tem nome legado', () => {
    expect(legacyNamesFor('ai_squad')).toEqual([]);
    expect(legacyNamesFor('workspaces')).toEqual([]);
  });
});

describe('resolveFlagWithLegacy', () => {
  it('nada gravado → undefined, para o chamador aplicar o default', () => {
    expect(resolveFlagWithLegacy('personas_sinteticas', from({}))).toBeUndefined();
  });

  it('só a chave gravada → é ela que vale', () => {
    expect(resolveFlagWithLegacy('personas_sinteticas', from({ personas_sinteticas: false }))).toBe(false);
    expect(resolveFlagWithLegacy('personas_sinteticas', from({ personas_sinteticas: true }))).toBe(true);
  });

  it.each(['Personas', 'Pesquisa Quali', 'pesquisa_quali'])(
    'só o nome legado "%s" gravado → é ele que vale',
    (nome) => {
      expect(resolveFlagWithLegacy('personas_sinteticas', from({ [nome]: false }))).toBe(false);
      expect(resolveFlagWithLegacy('personas_sinteticas', from({ [nome]: true }))).toBe(true);
    },
  );

  // A regra de negócio da fusão: quem tinha QUALQUER uma das duas tools não pode
  // perder acesso. Por isso a chave própria não vence sozinha — ela é mais um
  // termo do OR. Isto INVERTE a precedência de antes da unificação.
  it('chave false + legado true → true (uma ligada basta)', () => {
    expect(
      resolveFlagWithLegacy('personas_sinteticas', from({ personas_sinteticas: false, pesquisa_quali: true })),
    ).toBe(true);
  });

  it('chave true + legado false → true', () => {
    expect(
      resolveFlagWithLegacy('personas_sinteticas', from({ personas_sinteticas: true, pesquisa_quali: false })),
    ).toBe(true);
  });

  it('todos false → false', () => {
    expect(
      resolveFlagWithLegacy(
        'personas_sinteticas',
        from({ personas_sinteticas: false, Personas: false, 'Pesquisa Quali': false, pesquisa_quali: false }),
      ),
    ).toBe(false);
  });

  it('um legado ligado entre vários desligados → true', () => {
    expect(
      resolveFlagWithLegacy('personas_sinteticas', from({ Personas: false, 'Pesquisa Quali': true })),
    ).toBe(true);
  });

  it('tool sem legado se comporta como lookup direto', () => {
    expect(resolveFlagWithLegacy('ai_squad', from({ ai_squad: false }))).toBe(false);
    expect(resolveFlagWithLegacy('ai_squad', from({}))).toBeUndefined();
  });
});
