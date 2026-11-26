import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UserRepository } from '../user.repository';
import type { PrismaService } from '../prisma.service';
import { toEffectiveFeatureFlags } from '../../../domain/shared/feature-flags';

describe('UserRepository.upsert', () => {
  let tx: {
    user: {
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
  };
  let prisma: {
    tenant: { upsert: ReturnType<typeof vi.fn> };
    withTenant: ReturnType<typeof vi.fn>;
  };
  let repo: UserRepository;

  const params = {
    keycloakId: 'kc-123',
    email: 'user@mjv.com.br',
    name: 'User Name',
  };

  const tenantId = '11111111-1111-1111-1111-111111111111';

  beforeEach(() => {
    tx = {
      user: {
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
    };

    prisma = {
      tenant: {
        upsert: vi.fn().mockResolvedValue({ id: tenantId, slug: 'mjv', name: 'mjv.com.br' }),
      },
      withTenant: vi.fn().mockImplementation((_tenantId: string, fn: (tx: unknown) => unknown) => fn(tx)),
    };

    repo = new UserRepository(prisma as unknown as PrismaService);
  });

  it('atualiza last_access_at do usuário existente', async () => {
    const existing = {
      id: 'user-existing',
      keycloakId: params.keycloakId,
      email: params.email,
      name: params.name,
      tenantId,
    };
    tx.user.findFirst.mockResolvedValue(existing);

    await repo.upsert(params);

    expect(tx.user.update).toHaveBeenCalledTimes(1);
    const updateArg = tx.user.update.mock.calls[0][0];
    expect(updateArg.where).toEqual({ id: existing.id });
    expect(updateArg.data.lastAccessAt).toBeInstanceOf(Date);
    expect(tx.user.create).not.toHaveBeenCalled();
  });

  it('usuário existente: regrava a foto quando vier e devolve a nova', async () => {
    tx.user.findFirst.mockResolvedValue({
      id: 'user-existing',
      keycloakId: params.keycloakId,
      email: params.email,
      name: params.name,
      tenantId,
      avatarUrl: 'https://lh3.googleusercontent.com/a/antiga',
    });

    const record = await repo.upsert({ ...params, avatarUrl: 'https://lh3.googleusercontent.com/a/nova' });

    expect(tx.user.update.mock.calls[0]![0].data.avatarUrl).toBe('https://lh3.googleusercontent.com/a/nova');
    expect(record.avatarUrl).toBe('https://lh3.googleusercontent.com/a/nova');
  });

  it('usuário novo: nasce com a foto do Google', async () => {
    tx.user.findFirst.mockResolvedValue(null);
    tx.user.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'user-new',
      ...data,
    }));

    const record = await repo.upsert({ ...params, avatarUrl: 'https://lh3.googleusercontent.com/a/foto' });

    expect(tx.user.create.mock.calls[0]![0].data.avatarUrl).toBe('https://lh3.googleusercontent.com/a/foto');
    expect(record.avatarUrl).toBe('https://lh3.googleusercontent.com/a/foto');
  });

  it('grava last_access_at ao criar usuário novo', async () => {
    tx.user.findFirst.mockResolvedValue(null);
    tx.user.create.mockResolvedValue({
      id: 'user-new',
      keycloakId: params.keycloakId,
      email: params.email,
      name: params.name,
      tenantId,
    });

    await repo.upsert(params);

    expect(tx.user.create).toHaveBeenCalledTimes(1);
    const createArg = tx.user.create.mock.calls[0][0];
    expect(createArg.data.lastAccessAt).toBeInstanceOf(Date);
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  // MJVFF-01: novo @mjv.com.br nasce com todas as flags desligadas
  it('MJVFF-01: novo usuário @mjv.com.br é criado com featureFlags all-false', async () => {
    tx.user.findFirst.mockResolvedValue(null);
    tx.user.create.mockResolvedValue({
      id: 'user-new-mjv',
      keycloakId: 'kc-mjv',
      email: 'user@mjv.com.br',
      name: 'MJV User',
      tenantId,
    });

    await repo.upsert({ keycloakId: 'kc-mjv', email: 'user@mjv.com.br', name: 'MJV User' });

    const createArg = tx.user.create.mock.calls[0][0];
    const effective = toEffectiveFeatureFlags(createArg.data.featureFlags);
    expect(effective.workspaces).toBe(false);
    expect(Object.values(effective).every((v) => v === false)).toBe(true);
  });

  // MJVFF-02: flags efetivas via toEffectiveFeatureFlags resolvem workspaces:false
  it('MJVFF-02: featureFlags gravado para @mjv.com.br resolve workspaces:false via toEffectiveFeatureFlags', async () => {
    tx.user.findFirst.mockResolvedValue(null);
    tx.user.create.mockResolvedValue({
      id: 'user-new-mjv',
      keycloakId: 'kc-mjv',
      email: 'user@mjv.com.br',
      name: 'MJV User',
      tenantId,
    });

    await repo.upsert({ keycloakId: 'kc-mjv', email: 'user@mjv.com.br', name: 'MJV User' });

    const createArg = tx.user.create.mock.calls[0][0];
    expect(toEffectiveFeatureFlags(createArg.data.featureFlags)).toEqual({ workspaces: false });
  });

  // MJVFF-03: domínios que não sejam @mjv.com.br mantêm featureFlags undefined (null no DB)
  it('MJVFF-03: novo usuário de outro domínio não recebe featureFlags', async () => {
    tx.user.findFirst.mockResolvedValue(null);
    tx.user.create.mockResolvedValue({
      id: 'user-new-ext',
      keycloakId: 'kc-ext',
      email: 'user@gmail.com',
      name: 'External User',
      tenantId,
    });

    await repo.upsert({ keycloakId: 'kc-ext', email: 'user@gmail.com', name: 'External User' });

    const createArg = tx.user.create.mock.calls[0][0];
    expect(createArg.data.featureFlags).toBeUndefined();
  });

  // MJVFF-04: usuário já existente não tem featureFlags alterado
  it('MJVFF-04: usuário @mjv.com.br já existente não tem featureFlags alterado', async () => {
    const existingWithFlags = {
      id: 'user-existing-mjv',
      keycloakId: params.keycloakId,
      email: params.email,
      name: params.name,
      tenantId,
      featureFlags: [{ name: 'workspaces', enable: true }],
    };
    tx.user.findFirst.mockResolvedValue(existingWithFlags);

    await repo.upsert(params);

    expect(tx.user.update).toHaveBeenCalledTimes(1);
    const updateArg = tx.user.update.mock.calls[0][0];
    expect(updateArg.data.featureFlags).toBeUndefined();
    expect(tx.user.create).not.toHaveBeenCalled();
  });
});

describe('UserRepository.createForTenant — sem provedor de identidade (CPI-11)', () => {
  let tx: { user: { findFirst: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn> } };
  let prisma: {
    user: { findUnique: ReturnType<typeof vi.fn> };
    withTenant: ReturnType<typeof vi.fn>;
  };
  let repo: UserRepository;

  const tenantId = '22222222-2222-2222-2222-222222222222';

  beforeEach(() => {
    tx = { user: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn() } };
    prisma = {
      user: { findUnique: vi.fn() },
      withTenant: vi.fn().mockImplementation((_t: string, fn: (tx: unknown) => unknown) => fn(tx)),
    };
    repo = new UserRepository(prisma as unknown as PrismaService);
  });

  const base = { tenantId, email: 'ana@cliente.com.br', name: 'Ana', role: 'customer-member' };

  it('keycloakId null NÃO dispara o findUnique global', async () => {
    tx.user.create.mockResolvedValue({ id: 'u-1', keycloakId: null, ...base });

    await repo.createForTenant({ ...base, keycloakId: null });

    // Buscar por `keycloakId: null` casaria com qualquer usuário sem provedor e
    // devolveria o usuário errado como "já existe".
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(tx.user.create).toHaveBeenCalledTimes(1);
    expect(tx.user.create.mock.calls[0]?.[0]?.data.keycloakId).toBeNull();
  });

  it('dois usuários com keycloakId null no mesmo tenant não colidem', async () => {
    tx.user.create
      .mockResolvedValueOnce({ id: 'u-1', keycloakId: null, ...base })
      .mockResolvedValueOnce({ id: 'u-2', keycloakId: null, ...base, email: 'bruno@cliente.com.br' });

    const primeiro = await repo.createForTenant({ ...base, keycloakId: null });
    const segundo = await repo.createForTenant({
      ...base,
      email: 'bruno@cliente.com.br',
      keycloakId: null,
    });

    expect(primeiro.record.id).toBe('u-1');
    expect(primeiro.isNew).toBe(true);
    expect(segundo.record.id).toBe('u-2');
    expect(segundo.isNew).toBe(true);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('sem keycloakId, a idempotência fica por conta do e-mail dentro do tenant', async () => {
    tx.user.findFirst.mockResolvedValue({ id: 'u-ja-existe', keycloakId: null, ...base });

    const { record, isNew } = await repo.createForTenant({ ...base, keycloakId: null });

    expect(isNew).toBe(false);
    expect(record.id).toBe('u-ja-existe');
    expect(tx.user.create).not.toHaveBeenCalled();
  });

  it('keycloakId preenchido mantém o atalho cross-tenant de hoje', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'u-outro-tenant',
      keycloakId: 'kc-9',
      email: base.email,
      name: base.name,
      tenantId: 'outro-tenant',
    });

    const { record, isNew } = await repo.createForTenant({ ...base, keycloakId: 'kc-9' });

    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { keycloakId: 'kc-9' } });
    expect(isNew).toBe(false);
    expect(record.tenantId).toBe('outro-tenant');
    expect(tx.user.create).not.toHaveBeenCalled();
  });
});

describe('UserRepository.createMjvUser (CPI-05)', () => {
  let tx: { user: { findFirst: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn> } };
  let prisma: {
    tenant: { upsert: ReturnType<typeof vi.fn> };
    withTenant: ReturnType<typeof vi.fn>;
  };
  let repo: UserRepository;

  const mjvTenantId = '33333333-3333-3333-3333-333333333333';
  const params = { email: 'ana@mjv.com.br', name: 'Ana MJV', role: 'mjv-member' };

  beforeEach(() => {
    tx = { user: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn() } };
    prisma = {
      tenant: {
        upsert: vi.fn().mockResolvedValue({ id: mjvTenantId, slug: 'mjv', name: 'mjv.com.br' }),
      },
      withTenant: vi.fn().mockImplementation((_t: string, fn: (tx: unknown) => unknown) => fn(tx)),
    };
    repo = new UserRepository(prisma as unknown as PrismaService);
  });

  it('deriva o tenant do domínio do e-mail, não do cliente que convidou', async () => {
    tx.user.create.mockResolvedValue({
      id: 'u-mjv',
      keycloakId: null,
      email: params.email,
      name: params.name,
      tenantId: mjvTenantId,
    });

    const { record, isNew } = await repo.createMjvUser(params);

    expect(prisma.tenant.upsert).toHaveBeenCalledWith({
      where: { slug: 'mjv' },
      create: { name: 'mjv.com.br', slug: 'mjv' },
      update: {},
    });
    expect(prisma.withTenant).toHaveBeenCalledWith(mjvTenantId, expect.any(Function));
    expect(record.tenantId).toBe(mjvTenantId);
    expect(isNew).toBe(true);
  });

  it('cria com keycloakId null, o appRole recebido e as feature flags de MJV', async () => {
    tx.user.create.mockResolvedValue({
      id: 'u-mjv',
      keycloakId: null,
      email: params.email,
      name: params.name,
      tenantId: mjvTenantId,
    });

    await repo.createMjvUser(params);

    const data = tx.user.create.mock.calls[0]?.[0]?.data;
    expect(data.keycloakId).toBeNull();
    expect(data.appRole).toBe('mjv-member');
    expect(data.featureFlags).toBeDefined();
  });

  it('e-mail já existente devolve o usuário, sem duplicar', async () => {
    tx.user.findFirst.mockResolvedValue({
      id: 'u-ja-existe',
      keycloakId: null,
      email: params.email,
      name: params.name,
      tenantId: mjvTenantId,
    });

    const { record, isNew } = await repo.createMjvUser(params);

    expect(isNew).toBe(false);
    expect(record.id).toBe('u-ja-existe');
    expect(tx.user.create).not.toHaveBeenCalled();
  });
});

describe('UserRepository.touchLastAccess', () => {
  let update: ReturnType<typeof vi.fn>;
  let withTenant: ReturnType<typeof vi.fn>;
  let repo: UserRepository;

  beforeEach(() => {
    update = vi.fn().mockResolvedValue({});
    withTenant = vi.fn();
    repo = new UserRepository({
      user: { update },
      withTenant,
    } as unknown as PrismaService);
  });

  it('grava a data atual por id', async () => {
    await repo.touchLastAccess('user-7');

    expect(update).toHaveBeenCalledTimes(1);
    const arg = update.mock.calls[0]![0];
    expect(arg.where).toEqual({ id: 'user-7' });
    expect(arg.data.lastAccessAt).toBeInstanceOf(Date);
  });

  it('não escreve nenhum outro campo', async () => {
    await repo.touchLastAccess('user-7');

    expect(Object.keys(update.mock.calls[0]![0].data)).toEqual(['lastAccessAt']);
  });

  it('com avatarUrl, grava a foto na mesma escrita', async () => {
    await repo.touchLastAccess('user-7', 'https://lh3.googleusercontent.com/a/foto');

    expect(update).toHaveBeenCalledTimes(1);
    const { data } = update.mock.calls[0]![0];
    expect(data.lastAccessAt).toBeInstanceOf(Date);
    expect(data.avatarUrl).toBe('https://lh3.googleusercontent.com/a/foto');
  });

  // Escrita por chave primária, FORA do contexto RLS — mesmo padrão (e mesmo
  // motivo) de `findByEmailGlobally`: quem autentica resolve o usuário antes de
  // conhecer o tenant, então exigir `withTenant` aqui inverteria o fluxo.
  it('não usa withTenant', async () => {
    await repo.touchLastAccess('user-7');

    expect(withTenant).not.toHaveBeenCalled();
  });
});
