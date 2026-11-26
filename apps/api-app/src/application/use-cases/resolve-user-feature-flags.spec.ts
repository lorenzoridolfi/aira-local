import { describe, it, expect, vi } from 'vitest';
import { resolveUserFeatureFlags } from './resolve-user-feature-flags';
import { MjvAssignment } from '../../domain/mjv-assignment/mjv-assignment.entity';
import type { MjvAssignmentRepository } from '../../domain/mjv-assignment/mjv-assignment.repository';
import type { FeatureFlag } from '../../domain/shared/feature-flag.types';
import type { TenantToolsSettings } from '../../domain/shared/tenant-tools.types';
import { CustomerNotFoundError } from '../../domain/customer/customer-account.errors';
import type { GetTenantToolsUseCase } from '../customer/get-tenant-tools.usecase';

function makeRepo(): MjvAssignmentRepository {
  return {
    findAllByCustomer: vi.fn(),
    findAllByMjvUser: vi.fn(),
    findByUserAndCustomer: vi.fn(),
    save: vi.fn(),
    deleteByUserAndCustomer: vi.fn(),
    existsAssignment: vi.fn(),
  };
}

function assignment(customerId: string, featureFlags: FeatureFlag[] | null): MjvAssignment {
  return MjvAssignment.reconstitute({
    id: `assign-${customerId}`,
    mjvUserId: 'mjv-1',
    customerId,
    assignedAt: new Date(),
    featureFlags,
  });
}

describe('resolveUserFeatureFlags', () => {
  it('customer-member com feature_flags null → featureFlags plano com workspaces default-on (tenantId ignorado)', async () => {
    const repo = makeRepo();
    const result = await resolveUserFeatureFlags(
      { id: 'u1', tenantId: 'tenant-do-usuario', appRole: 'customer-member', featureFlags: null },
      repo,
    );

    expect(result.featureFlags).toEqual({ workspaces: true });
    expect(repo.findByUserAndCustomer).not.toHaveBeenCalled();
  });

  it('admin com feature_flags null → resolve via users.feature_flags (default-on)', async () => {
    const repo = makeRepo();
    const result = await resolveUserFeatureFlags(
      { id: 'u1', tenantId: 'tenant-do-usuario', appRole: 'admin', featureFlags: null },
      repo,
    );

    expect(result.featureFlags).toEqual({ workspaces: true });
  });

  it('customer-member com workspaces=false → featureFlags.workspaces === false', async () => {
    const repo = makeRepo();
    const result = await resolveUserFeatureFlags(
      { id: 'u1', tenantId: 'tenant-do-usuario', appRole: 'customer-member', featureFlags: [{ name: 'workspaces', enable: false }] },
      repo,
    );

    expect(result.featureFlags?.workspaces).toBe(false);
  });

  it('mjv-member com tenantId E assignment → featureFlags plano daquele cliente', async () => {
    const repo = makeRepo();
    (repo.findByUserAndCustomer as ReturnType<typeof vi.fn>).mockResolvedValue(
      assignment('cust-a', [{ name: 'workspaces', enable: false }]),
    );

    const result = await resolveUserFeatureFlags(
      { id: 'mjv-1', tenantId: 'tenant-do-usuario', appRole: 'mjv-member', featureFlags: null },
      repo,
      'cust-a',
    );

    expect(result.featureFlags?.workspaces).toBe(false);
    expect(repo.findByUserAndCustomer).toHaveBeenCalledWith('mjv-1', 'cust-a');
  });

  it('mjv-member com tenantId SEM assignment → {} (não vaza flags de cliente alheio)', async () => {
    const repo = makeRepo();
    (repo.findByUserAndCustomer as ReturnType<typeof vi.fn>).mockResolvedValue(null);

    const result = await resolveUserFeatureFlags(
      { id: 'mjv-1', tenantId: 'tenant-do-usuario', appRole: 'mjv-member', featureFlags: null },
      repo,
      'cust-x',
    );

    expect(result).toEqual({});
    expect(repo.findByUserAndCustomer).toHaveBeenCalledWith('mjv-1', 'cust-x');
  });

  it('mjv-member SEM tenantId → featureFlags do próprio usuário (sem lookup no assignment)', async () => {
    const repo = makeRepo();

    const result = await resolveUserFeatureFlags(
      { id: 'mjv-1', tenantId: 'tenant-do-usuario', appRole: 'mjv-member', featureFlags: [{ name: 'workspaces', enable: true }] },
      repo,
    );

    expect(result.featureFlags).toEqual({ workspaces: true });
    expect(repo.findByUserAndCustomer).not.toHaveBeenCalled();
  });

  it('mjv-member SEM tenantId e feature_flags null → featureFlags com default-on', async () => {
    const repo = makeRepo();

    const result = await resolveUserFeatureFlags(
      { id: 'mjv-1', tenantId: 'tenant-do-usuario', appRole: 'mjv-member', featureFlags: null },
      repo,
    );

    expect(result.featureFlags).toEqual({ workspaces: true });
    expect(repo.findByUserAndCustomer).not.toHaveBeenCalled();
  });

  // Perfil demo-febraban (ver apps/web/src/providers/demo-profile.ts). É uma
  // flag comum do array `{ name, enable }[]` — nenhuma migração envolvida — mas
  // NÃO pode virar default-on: o front resolve chave ausente pelo DEFAULT_ON, e
  // uma entrada aqui ligaria o demo para toda a base.
  describe('perfil demo-febraban', () => {
    it('não aparece no mapa efetivo quando não foi gravado (default-off)', async () => {
      const repo = makeRepo();

      const result = await resolveUserFeatureFlags(
        { id: 'u1', tenantId: 'tenant-do-usuario', appRole: 'customer-member', featureFlags: null },
        repo,
      );

      expect(result.featureFlags).not.toHaveProperty('demo_febraban');
    });

    it('gravado no usuário volta ligado no mapa efetivo', async () => {
      const repo = makeRepo();

      const result = await resolveUserFeatureFlags(
        {
          id: 'u1',
          tenantId: 'tenant-do-usuario',
          appRole: 'customer-member',
          featureFlags: [{ name: 'demo_febraban', enable: true }],
        },
        repo,
      );

      expect(result.featureFlags?.demo_febraban).toBe(true);
    });

    it('gravado no assignment vale por cliente para o mjv-*', async () => {
      const repo = makeRepo();
      (repo.findByUserAndCustomer as ReturnType<typeof vi.fn>).mockResolvedValue(
        assignment('cust-demo', [{ name: 'demo_febraban', enable: true }]),
      );

      const result = await resolveUserFeatureFlags(
        { id: 'mjv-1', tenantId: 'tenant-do-usuario', appRole: 'mjv-member', featureFlags: null },
        repo,
        'cust-demo',
      );

      expect(result.featureFlags?.demo_febraban).toBe(true);
    });
  });
});

/**
 * Dublê do `GetTenantToolsUseCase`: devolve o `tools_enabled` gravado.
 * `undefined` (sem argumento) = cliente com `tools_enabled` NULL.
 */
function fakeTenantTools(
  gravado: TenantToolsSettings | Record<string, unknown> | null = null,
): GetTenantToolsUseCase {
  return { execute: async () => gravado } as unknown as GetTenantToolsUseCase;
}

function tenantQueLanca(err: Error): GetTenantToolsUseCase {
  return {
    execute: async () => {
      throw err;
    },
  } as unknown as GetTenantToolsUseCase;
}

// A sessão leva a Quali do cliente junto das tools (spec
// `sidebar-pesquisa-independente-de-personas`).
const TODAS_TRUE = { personas_sinteticas: true, workspaces: true, ai_squad: true, pesquisa_quali: true };
const TODAS_FALSE = { personas_sinteticas: false, workspaces: false, ai_squad: false, pesquisa_quali: false };

// Ferramentas só no tenant (spec `ferramentas-so-no-tenant`, 30/09/2026): o
// `tools_enabled` do cliente em contexto viaja resolvido em `tenantTools` — é o
// que o menu e as áreas do web leem. As flags do usuário viajam CRUAS em
// `featureFlags` — decidem as ações. Nenhum dos dois capa o outro, e o plano
// não entra (não carrega mais ferramenta).
describe('resolveUserFeatureFlags — tenantTools', () => {
  it('customer devolve tenantTools do tools_enabled mesmo com a flag do usuário desligada', async () => {
    const result = await resolveUserFeatureFlags(
      {
        id: 'u1',
        tenantId: 'cust-1',
        appRole: 'customer-member',
        featureFlags: [
          { name: 'personas_sinteticas', enable: false },
          { name: 'ai_squad', enable: false },
        ],
      },
      makeRepo(),
      undefined,
      fakeTenantTools({ personas_sinteticas: true, workspaces: false, ai_squad: true }),
    );

    expect(result.tenantTools).toEqual({
      personas_sinteticas: true,
      workspaces: false,
      ai_squad: true,
      pesquisa_quali: true,
    });
    // A flag do usuário continua valendo em `featureFlags` (as ações leem dela).
    expect(result.featureFlags?.personas_sinteticas).toBe(false);
    expect(result.featureFlags?.ai_squad).toBe(false);
  });

  it('customer com tools_enabled NULL devolve as três true', async () => {
    const result = await resolveUserFeatureFlags(
      { id: 'u1', tenantId: 'cust-1', appRole: 'customer-admin', featureFlags: null },
      makeRepo(),
      undefined,
      fakeTenantTools(null),
    );

    expect(result.tenantTools).toEqual(TODAS_TRUE);
  });

  it('chave ausente no tools_enabled vale ligada', async () => {
    const result = await resolveUserFeatureFlags(
      { id: 'u1', tenantId: 'cust-1', appRole: 'admin', featureFlags: null },
      makeRepo(),
      undefined,
      fakeTenantTools({ ai_squad: false }),
    );

    expect(result.tenantTools).toEqual({
      personas_sinteticas: true,
      workspaces: true,
      ai_squad: false,
      pesquisa_quali: true,
    });
  });

  it('nome legado de Personas no tools_enabled liga a tool por OR', async () => {
    const result = await resolveUserFeatureFlags(
      { id: 'u1', tenantId: 'cust-1', appRole: 'customer-member', featureFlags: null },
      makeRepo(),
      undefined,
      fakeTenantTools({ personas_sinteticas: false, Personas: true }),
    );

    expect(result.tenantTools?.personas_sinteticas).toBe(true);
  });

  // Autenticar não pode depender da linha do cliente existir: não lança, e o
  // cliente que sumiu não disponibiliza tool nenhuma.
  it('cliente inexistente devolve as três false', async () => {
    const result = await resolveUserFeatureFlags(
      { id: 'u1', tenantId: 'cust-x', appRole: 'customer-member', featureFlags: null },
      makeRepo(),
      undefined,
      tenantQueLanca(new CustomerNotFoundError()),
    );

    expect(result.tenantTools).toEqual(TODAS_FALSE);
  });

  // A Quali do cliente viaja crua: o item "Pesquisas Quali" e a área /quali
  // seguem só ela, sem depender de Personas (spec
  // `sidebar-pesquisa-independente-de-personas`, SPQ-01).
  it('Quali ligada com Personas desligada no cliente → tenantTools a traz ligada', async () => {
    const result = await resolveUserFeatureFlags(
      { id: 'u1', tenantId: 'cust-1', appRole: 'customer-member', featureFlags: null },
      makeRepo(),
      undefined,
      fakeTenantTools({ personas_sinteticas: false, pesquisa_quali: true }),
    );

    expect(result.tenantTools).toMatchObject({ personas_sinteticas: false, pesquisa_quali: true });
  });

  it('Quali desligada no cliente → tenantTools a traz desligada, Personas segue', async () => {
    const result = await resolveUserFeatureFlags(
      { id: 'mjv-1', tenantId: 'mjv', appRole: 'mjv-admin', featureFlags: null },
      makeRepo(),
      'cust-1',
      fakeTenantTools({ pesquisa_quali: false }),
    );

    expect(result.tenantTools).toMatchObject({ personas_sinteticas: true, pesquisa_quali: false });
  });

  it('mjv-admin com cliente devolve tenantTools do cliente e as flags da atribuição', async () => {
    const repo = makeRepo();
    vi.mocked(repo.findByUserAndCustomer).mockResolvedValue(
      assignment('cust-1', [
        { name: 'ai_squad', enable: true },
        { name: 'personas_sinteticas', enable: false },
      ]),
    );

    const result = await resolveUserFeatureFlags(
      { id: 'mjv-1', tenantId: 'mjv', appRole: 'mjv-admin', featureFlags: null },
      repo,
      'cust-1',
      fakeTenantTools({ personas_sinteticas: true, workspaces: true, ai_squad: false }),
    );

    expect(result.tenantTools).toEqual({
      personas_sinteticas: true,
      workspaces: true,
      ai_squad: false,
      pesquisa_quali: true,
    });
    // D-8: as flags são as da atribuição, sem o tenant por cima.
    expect(result.featureFlags).toMatchObject({ ai_squad: true, personas_sinteticas: false });
  });

  it('mjv-admin com cliente e sem atribuição devolve tenantTools do cliente', async () => {
    const repo = makeRepo();
    vi.mocked(repo.findByUserAndCustomer).mockResolvedValue(null);

    const result = await resolveUserFeatureFlags(
      { id: 'mjv-1', tenantId: 'mjv', appRole: 'mjv-admin', featureFlags: null },
      repo,
      'cust-1',
      fakeTenantTools({ ai_squad: false }),
    );

    expect(result.tenantTools).toEqual({
      personas_sinteticas: true,
      workspaces: true,
      ai_squad: false,
      pesquisa_quali: true,
    });
  });

  it('mjv-member atribuído devolve tenantTools do cliente', async () => {
    const repo = makeRepo();
    vi.mocked(repo.findByUserAndCustomer).mockResolvedValue(assignment('cust-1', null));

    const result = await resolveUserFeatureFlags(
      { id: 'mjv-2', tenantId: 'mjv', appRole: 'mjv-member', featureFlags: null },
      repo,
      'cust-1',
      fakeTenantTools(TODAS_FALSE),
    );

    expect(result.tenantTools).toEqual(TODAS_FALSE);
  });

  // Sem cliente selecionado não há tenant a ler: o MJV não está operando em
  // nome de ninguém, e o front mantém o escape dele.
  it('mjv sem cliente não devolve tenantTools', async () => {
    const getTenantTools = fakeTenantTools(TODAS_FALSE);
    const spy = vi.spyOn(getTenantTools, 'execute');

    const result = await resolveUserFeatureFlags(
      {
        id: 'mjv-1',
        tenantId: 'mjv',
        appRole: 'mjv-admin',
        featureFlags: [{ name: 'ai_squad', enable: true }],
      },
      makeRepo(),
      undefined,
      getTenantTools,
    );

    expect(result).not.toHaveProperty('tenantTools');
    expect(result.featureFlags?.ai_squad).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  // A atribuição é a concessão de acesso ao cliente: sem ela, nada do cliente.
  it('mjv-member sem atribuição devolve {}', async () => {
    const repo = makeRepo();
    vi.mocked(repo.findByUserAndCustomer).mockResolvedValue(null);

    const result = await resolveUserFeatureFlags(
      { id: 'mjv-2', tenantId: 'mjv', appRole: 'mjv-member', featureFlags: null },
      repo,
      'cust-1',
      fakeTenantTools(TODAS_TRUE),
    );

    expect(result).toEqual({});
  });

  it('a resposta traz só featureFlags e tenantTools', async () => {
    const result = await resolveUserFeatureFlags(
      { id: 'u1', tenantId: 'cust-1', appRole: 'customer-admin', featureFlags: null },
      makeRepo(),
      undefined,
      fakeTenantTools(null),
    );

    expect(Object.keys(result).sort()).toEqual(['featureFlags', 'tenantTools']);
  });
});

// Sem teto na leitura (D-8): até 30/09/2026 o plano capava `featureFlags` (teto
// para customer-*, valor cravado para mjv-*, teto zero sem plano). Os testes abaixo são os daquele teto, INVERTIDOS: o tenant desligado
// não mexe na flag do usuário — quem esconde a área é o `tenantTools`.
describe('resolveUserFeatureFlags — featureFlags sem teto', () => {
  it('featureFlags do customer não é capado pelo tenant', async () => {
    const result = await resolveUserFeatureFlags(
      {
        id: 'u1',
        tenantId: 'cust-1',
        appRole: 'customer-admin',
        featureFlags: [
          { name: 'ai_squad', enable: true },
          { name: 'personas_sinteticas', enable: true },
        ],
      },
      makeRepo(),
      undefined,
      fakeTenantTools(TODAS_FALSE),
    );

    expect(result.featureFlags).toMatchObject({ ai_squad: true, personas_sinteticas: true });
    expect(result.tenantTools).toEqual(TODAS_FALSE);
  });

  it('mjv-* com cliente: tool ligada na atribuição segue true com o tenant desligado', async () => {
    const repo = makeRepo();
    vi.mocked(repo.findByUserAndCustomer).mockResolvedValue(
      assignment('cust-1', [{ name: 'ai_squad', enable: true }]),
    );

    const result = await resolveUserFeatureFlags(
      { id: 'mjv-1', tenantId: 'mjv', appRole: 'mjv-member', featureFlags: null },
      repo,
      'cust-1',
      fakeTenantTools(TODAS_FALSE),
    );

    expect(result.featureFlags?.ai_squad).toBe(true);
  });

  it('mjv-* com cliente: o tenant ligado não religa o que a atribuição desligou', async () => {
    const repo = makeRepo();
    vi.mocked(repo.findByUserAndCustomer).mockResolvedValue(
      assignment('cust-1', [{ name: 'ai_squad', enable: false }]),
    );

    const result = await resolveUserFeatureFlags(
      { id: 'mjv-1', tenantId: 'mjv', appRole: 'mjv-member', featureFlags: null },
      repo,
      'cust-1',
      fakeTenantTools(TODAS_TRUE),
    );

    expect(result.featureFlags?.ai_squad).toBe(false);
    expect(result.tenantTools?.ai_squad).toBe(true);
  });

  it('customer-*: o tenant ligado não religa o que o admin desligou no membro', async () => {
    const result = await resolveUserFeatureFlags(
      {
        id: 'u1',
        tenantId: 'cust-1',
        appRole: 'customer-member',
        featureFlags: [{ name: 'ai_squad', enable: false }],
      },
      makeRepo(),
      undefined,
      fakeTenantTools(TODAS_TRUE),
    );

    expect(result.featureFlags?.ai_squad).toBe(false);
  });

  // `workspaces` é DEFAULT_ON no `toEffectiveFeatureFlags`; o tenant não o derruba.
  it('o default-on de workspaces não é derrubado pelo tenant desligado', async () => {
    const repo = makeRepo();
    vi.mocked(repo.findByUserAndCustomer).mockResolvedValue(assignment('cust-1', null));

    const result = await resolveUserFeatureFlags(
      { id: 'mjv-1', tenantId: 'mjv', appRole: 'mjv-admin', featureFlags: null },
      repo,
      'cust-1',
      fakeTenantTools({ workspaces: false }),
    );

    expect(result.featureFlags?.workspaces).toBe(true);
    expect(result.tenantTools?.workspaces).toBe(false);
  });

  it('os nomes legados de Personas do usuário não são zerados pelo tenant', async () => {
    const result = await resolveUserFeatureFlags(
      {
        id: 'u1',
        tenantId: 'cust-1',
        appRole: 'customer-member',
        featureFlags: [{ name: 'Personas', enable: true }],
      },
      makeRepo(),
      undefined,
      fakeTenantTools({ personas_sinteticas: false }),
    );

    expect(result.featureFlags).toMatchObject({ Personas: true, personas_sinteticas: true });
  });

  it('cliente inexistente não derruba a resolução nem zera as flags do usuário', async () => {
    const result = await resolveUserFeatureFlags(
      {
        id: 'u1',
        tenantId: 'tenant-orfao',
        appRole: 'customer-admin',
        featureFlags: [{ name: 'ai_squad', enable: true }],
      },
      makeRepo(),
      undefined,
      tenantQueLanca(new CustomerNotFoundError()),
    );

    expect(result.featureFlags?.ai_squad).toBe(true);
    expect(result.tenantTools).toEqual(TODAS_FALSE);
  });

  // D-10 de `sidebar-menus-pelo-plano` segue: o resto da atribuição vale por cliente.
  it('flag que não é tool (demo_febraban) da atribuição continua valendo', async () => {
    const repo = makeRepo();
    vi.mocked(repo.findByUserAndCustomer).mockResolvedValue(
      assignment('cust-1', [{ name: 'demo_febraban', enable: true }]),
    );

    const result = await resolveUserFeatureFlags(
      { id: 'mjv-1', tenantId: 'mjv', appRole: 'mjv-member', featureFlags: null },
      repo,
      'cust-1',
      fakeTenantTools(TODAS_FALSE),
    );

    expect(result.featureFlags?.demo_febraban).toBe(true);
  });

  // ⚠️ Banco fora do ar NÃO pode virar "sem tools" silencioso — o catch é por
  // TIPO, não cego.
  it('erro que não é CustomerNotFound sobe', async () => {
    await expect(
      resolveUserFeatureFlags(
        { id: 'u1', tenantId: 'cust-1', appRole: 'customer-admin', featureFlags: null },
        makeRepo(),
        undefined,
        tenantQueLanca(new Error('connection terminated')),
      ),
    ).rejects.toThrow('connection terminated');
  });
});

// A Quali é recurso de Personas no `tools_enabled` do cliente: só chega ao
// usuário por esta leitura (`fixarQuali`), e é a única regra cruzada que fica.
describe('resolveUserFeatureFlags — pesquisa_quali: a Quali do cliente', () => {
  it('customer-*: desligada no cliente sai false, e Personas segue ligada', async () => {
    const result = await resolveUserFeatureFlags(
      { id: 'u1', tenantId: 'cust-1', appRole: 'customer-member', featureFlags: null },
      makeRepo(),
      undefined,
      fakeTenantTools({ ...TODAS_TRUE, pesquisa_quali: false }),
    );

    expect(result.featureFlags?.pesquisa_quali).toBe(false);
    // Personas ligada é chave ausente (default-on no front), nunca `false`.
    expect(result.featureFlags?.personas_sinteticas).not.toBe(false);
  });

  it('customer-*: ausente no tools_enabled vale ligada', async () => {
    const result = await resolveUserFeatureFlags(
      { id: 'u1', tenantId: 'cust-1', appRole: 'customer-member', featureFlags: null },
      makeRepo(),
      undefined,
      fakeTenantTools(TODAS_TRUE),
    );

    expect(result.featureFlags?.pesquisa_quali).toBe(true);
  });

  it('customer-*: tools_enabled NULL vale Quali ligada', async () => {
    const result = await resolveUserFeatureFlags(
      { id: 'u1', tenantId: 'cust-1', appRole: 'customer-member', featureFlags: null },
      makeRepo(),
      undefined,
      fakeTenantTools(null),
    );

    expect(result.featureFlags?.pesquisa_quali).toBe(true);
  });

  // A matriz do membro sobrescreve a Quali: a flag do próprio usuário vence a do cliente.
  it('customer-*: a Quali do membro vence a do cliente', async () => {
    const result = await resolveUserFeatureFlags(
      {
        id: 'u1',
        tenantId: 'cust-1',
        appRole: 'customer-member',
        featureFlags: [{ name: 'pesquisa_quali', enable: true }],
      },
      makeRepo(),
      undefined,
      fakeTenantTools({ ...TODAS_TRUE, pesquisa_quali: false }),
    );

    expect(result.featureFlags?.pesquisa_quali).toBe(true);
  });

  it('mjv-* com cliente: a Quali da atribuição vence a do cliente', async () => {
    const repo = makeRepo();
    vi.mocked(repo.findByUserAndCustomer).mockResolvedValue(
      assignment('cust-1', [{ name: 'pesquisa_quali', enable: false }]),
    );

    const result = await resolveUserFeatureFlags(
      { id: 'mjv-1', tenantId: 'mjv', appRole: 'mjv-member', featureFlags: null },
      repo,
      'cust-1',
      fakeTenantTools(TODAS_TRUE),
    );

    expect(result.featureFlags?.pesquisa_quali).toBe(false);
  });

  // A edição da Pesquisa não depende da de Personas (spec
  // `quali-edicao-pela-tool-de-pesquisa`, QED-01).
  it('customer-*: com Personas desligada no membro segue a Quali do cliente', async () => {
    const result = await resolveUserFeatureFlags(
      {
        id: 'u1',
        tenantId: 'cust-1',
        appRole: 'customer-member',
        featureFlags: [{ name: 'personas_sinteticas', enable: false }],
      },
      makeRepo(),
      undefined,
      fakeTenantTools(TODAS_TRUE),
    );

    expect(result.featureFlags).toMatchObject({ personas_sinteticas: false, pesquisa_quali: true });
  });

  it('mjv-* com cliente: segue a Quali do cliente', async () => {
    const repo = makeRepo();
    vi.mocked(repo.findByUserAndCustomer).mockResolvedValue(null);

    const result = await resolveUserFeatureFlags(
      { id: 'mjv-1', tenantId: 'mjv', appRole: 'mjv-admin', featureFlags: null },
      repo,
      'cust-1',
      fakeTenantTools({ ...TODAS_TRUE, pesquisa_quali: false }),
    );

    expect(result.featureFlags?.pesquisa_quali).toBe(false);
  });

  it('cliente inexistente: sai false', async () => {
    const result = await resolveUserFeatureFlags(
      { id: 'u1', tenantId: 'orfao', appRole: 'customer-member', featureFlags: null },
      makeRepo(),
      undefined,
      tenantQueLanca(new CustomerNotFoundError()),
    );

    expect(result.featureFlags?.pesquisa_quali).toBe(false);
  });
});
