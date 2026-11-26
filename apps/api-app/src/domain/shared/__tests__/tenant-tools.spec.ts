import { describe, it, expect } from 'vitest';
import { resolveTenantTools, TOOL_KEYS } from '../tenant-tools';

const TUDO_LIGADO = { personas_sinteticas: true, workspaces: true, ai_squad: true };

describe('resolveTenantTools', () => {
  it('NULL (nunca configurado) liga as três tools', () => {
    expect(resolveTenantTools(null)).toEqual(TUDO_LIGADO);
  });

  it('objeto vazio liga as três tools (chave ausente = ligada)', () => {
    expect(resolveTenantTools({})).toEqual(TUDO_LIGADO);
  });

  it('tudo false devolve as três false', () => {
    expect(
      resolveTenantTools({ personas_sinteticas: false, workspaces: false, ai_squad: false }),
    ).toEqual({ personas_sinteticas: false, workspaces: false, ai_squad: false });
  });

  it('só uma tool false desliga só ela; as ausentes ficam ligadas', () => {
    expect(resolveTenantTools({ ai_squad: false })).toEqual({
      personas_sinteticas: true,
      workspaces: true,
      ai_squad: false,
    });
  });

  it('nome legado `Personas: true` liga Personas quando a chave nova está ausente', () => {
    expect(resolveTenantTools({ Personas: true }).personas_sinteticas).toBe(true);
  });

  it('nome legado `Personas: true` vence a chave nova false (OR)', () => {
    expect(
      resolveTenantTools({ personas_sinteticas: false, Personas: true }).personas_sinteticas,
    ).toBe(true);
  });

  it('nome legado `Personas: false` sozinho desliga Personas', () => {
    expect(resolveTenantTools({ Personas: false }).personas_sinteticas).toBe(false);
  });

  it('`pesquisa_quali: true` NÃO liga Personas desligada (é o recurso Quali)', () => {
    expect(
      resolveTenantTools({ personas_sinteticas: false, pesquisa_quali: true }).personas_sinteticas,
    ).toBe(false);
  });

  it('`pesquisa_quali: false` NÃO desliga Personas', () => {
    expect(resolveTenantTools({ pesquisa_quali: false }).personas_sinteticas).toBe(true);
  });

  it('valor não booleano é ignorado (vale como ausente)', () => {
    expect(resolveTenantTools({ ai_squad: 'false' as unknown as boolean }).ai_squad).toBe(true);
  });

  it('devolve só as três tools, sem vazar recursos nem legados', () => {
    expect(
      Object.keys(resolveTenantTools({ pesquisa_quali: false, Personas: true, demo: true })),
    ).toEqual([...TOOL_KEYS]);
  });
});
