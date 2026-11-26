import { describe, it, expect } from 'vitest';
import { toEffectiveFeatureFlags } from '../feature-flags';
import type { FeatureFlag } from '../feature-flag.types';

describe('toEffectiveFeatureFlags', () => {
  it('null retorna apenas workspaces default-on', () => {
    expect(toEffectiveFeatureFlags(null)).toEqual({ workspaces: true });
  });

  it('item explícito de workspaces vence o default', () => {
    const flags: FeatureFlag[] = [{ name: 'workspaces', enable: false }];
    expect(toEffectiveFeatureFlags(flags)).toEqual({ workspaces: false });
  });

  it('preserva workspaces default-on ao adicionar outra flag', () => {
    const flags: FeatureFlag[] = [{ name: 'outra', enable: true }];
    expect(toEffectiveFeatureFlags(flags)).toEqual({
      workspaces: true,
      outra: true,
    });
  });

  it('aplica o valor explícito de workspaces sobre o default', () => {
    const flags: FeatureFlag[] = [
      { name: 'workspaces', enable: false },
      { name: 'outra', enable: true },
    ];
    expect(toEffectiveFeatureFlags(flags)).toEqual({
      workspaces: false,
      outra: true,
    });
  });
});

// Personas e Pesquisa Quali viraram UMA tool. A ponte agrega por OR: quem tinha
// qualquer uma das duas — sob qualquer um dos três nomes já usados — continua
// entrando. Sem isso o deploy tiraria acesso de quem só tinha Quali.
describe('toEffectiveFeatureFlags — vocabulário antigo da área de Personas', () => {
  it.each(['Personas', 'Pesquisa Quali'])(
    '"%s" desligado alimenta personas_sinteticas',
    (nome) => {
      expect(toEffectiveFeatureFlags([{ name: nome, enable: false }]).personas_sinteticas).toBe(false);
    },
  );

  it.each(['Personas', 'Pesquisa Quali'])(
    '"%s" ligado alimenta personas_sinteticas',
    (nome) => {
      expect(toEffectiveFeatureFlags([{ name: nome, enable: true }]).personas_sinteticas).toBe(true);
    },
  );

  // A chave própria NÃO vence sozinha: é mais um termo do OR. Antes da fusão a
  // regra era o contrário, e mudou de propósito.
  it('chave desligada + legado ligado → ligada', () => {
    const flags: FeatureFlag[] = [
      { name: 'personas_sinteticas', enable: false },
      { name: 'Personas', enable: true },
    ];
    expect(toEffectiveFeatureFlags(flags).personas_sinteticas).toBe(true);
  });

  // Desde 25/09 `pesquisa_quali` na flag do usuário é a Quali, um recurso de
  // Personas: somá-la a Personas religaria a área desligada.
  it('pesquisa_quali é a Quali: não alimenta personas_sinteticas', () => {
    const mapa = toEffectiveFeatureFlags([
      { name: 'personas_sinteticas', enable: false },
      { name: 'pesquisa_quali', enable: true },
    ]);
    expect(mapa.personas_sinteticas).toBe(false);
    expect(mapa.pesquisa_quali).toBe(true);
  });

  it('a ordem das entradas não muda o resultado', () => {
    const a: FeatureFlag[] = [
      { name: 'Pesquisa Quali', enable: true },
      { name: 'personas_sinteticas', enable: false },
    ];
    const b: FeatureFlag[] = [
      { name: 'personas_sinteticas', enable: false },
      { name: 'Pesquisa Quali', enable: true },
    ];
    expect(toEffectiveFeatureFlags(a).personas_sinteticas).toBe(true);
    expect(toEffectiveFeatureFlags(b).personas_sinteticas).toBe(true);
  });

  it('todos desligados → desligada', () => {
    const flags: FeatureFlag[] = [
      { name: 'personas_sinteticas', enable: false },
      { name: 'Personas', enable: false },
      { name: 'Pesquisa Quali', enable: false },
    ];
    expect(toEffectiveFeatureFlags(flags).personas_sinteticas).toBe(false);
  });

  it('o nome legado continua no mapa sob si mesmo', () => {
    const mapa = toEffectiveFeatureFlags([{ name: 'Personas', enable: false }]);
    expect(mapa.Personas).toBe(false);
    expect(mapa.personas_sinteticas).toBe(false);
  });

  it('tool sem legado não ganha entrada nenhuma', () => {
    expect(toEffectiveFeatureFlags([{ name: 'ai_squad', enable: false }])).toEqual({
      workspaces: true,
      ai_squad: false,
    });
  });
});
