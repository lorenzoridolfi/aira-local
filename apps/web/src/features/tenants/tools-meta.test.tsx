import { describe, it, expect } from 'vitest';
import { TOOL_META, DEFAULT_TOOLS_ENABLED, resolveToolsEnabled } from './tools-meta';
import type { TenantToolsEnabled } from './types';

describe('TOOL_META', () => {
  it('lista as três tools do produto, nesta ordem', () => {
    expect(TOOL_META.map((t) => t.key)).toEqual([
      'personas_sinteticas',
      'workspaces',
      'ai_squad',
    ]);
  });

  // O rótulo é o nome do grupo do menu que a tool governa — "Personas" sozinho
  // esconderia do admin que o card também liga e desliga a Pesquisa Quali.
  it('a tool da área de Personas se chama "Personas"', () => {
    expect(TOOL_META[0].label).toBe('Personas');
  });

  it('cobre exatamente as chaves de DEFAULT_TOOLS_ENABLED', () => {
    expect(TOOL_META.map((t) => t.key).sort()).toEqual(
      Object.keys(DEFAULT_TOOLS_ENABLED).sort(),
    );
  });
});

describe('resolveToolsEnabled', () => {
  it('sem nada gravado, todas as tools valem ligadas', () => {
    expect(resolveToolsEnabled(null)).toEqual(DEFAULT_TOOLS_ENABLED);
    expect(resolveToolsEnabled(undefined)).toEqual(DEFAULT_TOOLS_ENABLED);
  });

  it('preserva o que está gravado, inclusive false', () => {
    const resolvido = resolveToolsEnabled({
      personas_sinteticas: false,
      workspaces: false,
      ai_squad: true,
    });
    expect(resolvido).toEqual({
      personas_sinteticas: false,
      workspaces: false,
      ai_squad: true,
    });
  });

  // O `?? DEFAULT_TOOLS_ENABLED` antigo era tudo-ou-nada: um objeto gravado
  // antes de a tool existir não é null, então o fallback não disparava e a tool
  // nova lia `undefined`. Aqui o default é chave a chave.
  it('tool ausente do gravado vale ligada sem descartar as demais', () => {
    const resolvido = resolveToolsEnabled({ personas_sinteticas: false });
    expect(resolvido).toEqual({
      personas_sinteticas: false,
      workspaces: true,
      ai_squad: true,
    });
  });

  it('chave que não é mais tool fica de fora do resultado', () => {
    const gravadoAntigo = {
      personas_sinteticas: true,
      aira_insights: false,
      radar_trends: false,
    } as unknown as Partial<TenantToolsEnabled>;

    const resolvido = resolveToolsEnabled(gravadoAntigo);

    expect(resolvido).toEqual(DEFAULT_TOOLS_ENABLED);
    expect(resolvido).not.toHaveProperty('aira_insights');
    expect(resolvido).not.toHaveProperty('radar_trends');
  });

  // Desde 24/09 `pesquisa_quali` no cliente é a Quali, recurso de Personas, e
  // não entra mais na soma de Personas: a Quali ligada não ressuscita a área.
  it('Personas desligada com a Quali ligada segue desligada', () => {
    const gravado = {
      personas_sinteticas: false,
      pesquisa_quali: true,
    } as unknown as Partial<TenantToolsEnabled>;

    expect(resolveToolsEnabled(gravado).personas_sinteticas).toBe(false);
  });

  it('cliente com só as Personas ligadas idem', () => {
    const gravado = {
      personas_sinteticas: true,
      pesquisa_quali: false,
    } as unknown as Partial<TenantToolsEnabled>;

    expect(resolveToolsEnabled(gravado).personas_sinteticas).toBe(true);
  });

  it('cliente com as duas desligadas segue desligado', () => {
    const gravado = {
      personas_sinteticas: false,
      pesquisa_quali: false,
    } as unknown as Partial<TenantToolsEnabled>;

    expect(resolveToolsEnabled(gravado).personas_sinteticas).toBe(false);
  });

  it('a Quali gravada volta no resultado, e ausente não aparece', () => {
    expect(resolveToolsEnabled({ pesquisa_quali: false }).pesquisa_quali).toBe(false);
    expect(resolveToolsEnabled({})).not.toHaveProperty('pesquisa_quali');
  });

  it('não muta o objeto gravado nem o default', () => {
    const gravado: Partial<TenantToolsEnabled> = { ai_squad: false };
    const resolvido = resolveToolsEnabled(gravado);
    resolvido.personas_sinteticas = false;

    expect(gravado).toEqual({ ai_squad: false });
    expect(DEFAULT_TOOLS_ENABLED.personas_sinteticas).toBe(true);
  });
});
