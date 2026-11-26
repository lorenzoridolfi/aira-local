import { describe, it, expect, beforeEach, vi } from 'vitest';
import { VerifyCredentialsUseCase, toAppUser } from '../verify-credentials.use-case';
import { FindUserByEmailUseCase } from '../find-user-by-email.use-case';
import type { UserRepository } from '../../../infrastructure/prisma/user.repository';
import type { PasswordService } from '../../../infrastructure/users/password.service';
import type { MjvAssignmentRepository } from '../../../domain/mjv-assignment/mjv-assignment.repository';
import { NotFoundError } from '../../../domain/errors';
import type { GetTenantToolsUseCase } from '../../customer/get-tenant-tools.usecase';

/** O `tools_enabled` gravado do cliente e o que a sessão devolve dele. */
const TOOLS_DO_TENANT = { personas_sinteticas: true, workspaces: false, ai_squad: true, pesquisa_quali: true };

function fakeTenantTools(gravado: Record<string, boolean> | null): GetTenantToolsUseCase {
  return { execute: async () => gravado } as unknown as GetTenantToolsUseCase;
}

// Estes dois casos de uso formam o contrato interno api-app → api-auth. Duas propriedades
// deles são de segurança, não de conveniência, e é o que os testes travam:
//
//  1. `verify` responde `{ valid: false }` SEM distinguir o motivo — inexistente, inativo
//     e sem senha local dão a mesma resposta. Distinguir viraria enumeração de usuários;
//  2. nenhuma das duas saídas carrega `passwordHash`. `toAppUser` é a projeção que
//     garante isso, e há teste que falha se um campo novo escapar por ela.
//
// A resolução de flags por tenant é compartilhada (`resolveUserFeatureFlags`) e entra aqui
// pelo caminho real, não mockada: é ela que impede um mjv-* de herdar flags de um cliente
// em que não tem assignment.

/* eslint-disable @typescript-eslint/no-explicit-any */

function makeUser(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'user-1',
    email: 'ana@acme.com',
    name: 'Ana Silva',
    appRole: 'customer-admin',
    tenantId: 'tenant-1',
    status: 'active',
    passwordHash: '$argon2id$hash',
    featureFlags: null,
    ...over,
  };
}

describe('VerifyCredentialsUseCase', () => {
  let userRepository: any;
  let passwordService: any;
  let assignmentRepo: any;
  let usecase: VerifyCredentialsUseCase;

  beforeEach(() => {
    userRepository = {
      findByEmailGlobally: vi.fn().mockResolvedValue(makeUser()),
      touchLastAccess: vi.fn().mockResolvedValue(undefined),
    };
    passwordService = { verify: vi.fn().mockResolvedValue(true) };
    assignmentRepo = { findByUserAndCustomer: vi.fn().mockResolvedValue(null) };

    usecase = new VerifyCredentialsUseCase(
      userRepository as UserRepository,
      passwordService as PasswordService,
      assignmentRepo as MjvAssignmentRepository,
      // Estes casos falam de credencial e de assignment, não de tools: o
      // `tenantTools` tem spec própria (`resolve-user-feature-flags`).
      fakeTenantTools(TOOLS_DO_TENANT),
    );
  });

  describe('credencial válida', () => {
    it('devolve valid true com a projeção pública do usuário', async () => {
      const resultado = await usecase.execute('ana@acme.com', 'senha-certa');

      expect(resultado.valid).toBe(true);
      expect(resultado.user).toMatchObject({
        id: 'user-1',
        email: 'ana@acme.com',
        name: 'Ana Silva',
        appRole: 'customer-admin',
        tenantId: 'tenant-1',
        status: 'active',
      });
    });

    it('NUNCA devolve passwordHash', async () => {
      const resultado = await usecase.execute('ana@acme.com', 'senha-certa');

      expect(resultado.user).not.toHaveProperty('passwordHash');
      expect(JSON.stringify(resultado)).not.toContain('argon2id');
    });

    it('compara a senha contra o hash gravado, não contra o e-mail', async () => {
      await usecase.execute('ana@acme.com', 'senha-certa');

      expect(passwordService.verify).toHaveBeenCalledWith('$argon2id$hash', 'senha-certa');
    });

    it('busca o usuário globalmente (o login não conhece tenant)', async () => {
      await usecase.execute('ana@acme.com', 'senha-certa');

      expect(userRepository.findByEmailGlobally).toHaveBeenCalledWith('ana@acme.com');
    });

    // Sem esta escrita, `users.last_access_at` fica NULL para sempre em quem
    // entra por credencial local — só o caminho SSO (`UserRepository.upsert`)
    // gravava. Era metade da razão de a coluna "último acesso" da Visão geral
    // não ter dado nenhum para mostrar.
    it('carimba o último acesso do usuário que entrou', async () => {
      await usecase.execute('ana@acme.com', 'senha-certa');

      expect(userRepository.touchLastAccess).toHaveBeenCalledWith('user-1');
    });

    // Um campo de registro não pode negar uma autenticação válida.
    it('falha ao carimbar NÃO derruba o login', async () => {
      userRepository.touchLastAccess.mockRejectedValue(new Error('banco fora do ar'));

      const resultado = await usecase.execute('ana@acme.com', 'senha-certa');

      expect(resultado.valid).toBe(true);
      expect(resultado.user).toMatchObject({ id: 'user-1', email: 'ana@acme.com' });
    });
  });

  describe('resposta genérica de falha', () => {
    it('usuário inexistente → valid false, sem verificar senha', async () => {
      userRepository.findByEmailGlobally.mockResolvedValue(null);

      await expect(usecase.execute('ninguem@acme.com', 'x')).resolves.toEqual({ valid: false });
      expect(passwordService.verify).not.toHaveBeenCalled();
    });

    it('usuário inativo → valid false, sem verificar senha', async () => {
      userRepository.findByEmailGlobally.mockResolvedValue(makeUser({ status: 'disabled' }));

      await expect(usecase.execute('ana@acme.com', 'senha-certa')).resolves.toEqual({
        valid: false,
      });
      expect(passwordService.verify).not.toHaveBeenCalled();
    });

    it('usuário sem senha local (SSO) → valid false', async () => {
      userRepository.findByEmailGlobally.mockResolvedValue(makeUser({ passwordHash: null }));

      await expect(usecase.execute('ana@acme.com', 'x')).resolves.toEqual({ valid: false });
      expect(passwordService.verify).not.toHaveBeenCalled();
    });

    it('senha errada → valid false', async () => {
      passwordService.verify.mockResolvedValue(false);

      await expect(usecase.execute('ana@acme.com', 'senha-errada')).resolves.toEqual({
        valid: false,
      });
    });

    // O carimbo de último acesso NÃO pode sair numa tentativa recusada: registrar
    // acesso para quem não entrou mentiria de forma plausível — pior que não
    // registrar. A ordem no use case (depois de todos os early returns E depois
    // da senha conferir) é o que garante isso, e é o que estes casos travam.
    it.each([
      ['usuário inexistente', () => userRepository.findByEmailGlobally.mockResolvedValue(null)],
      [
        'usuário inativo',
        () => userRepository.findByEmailGlobally.mockResolvedValue(makeUser({ status: 'disabled' })),
      ],
      [
        'sem senha local',
        () =>
          userRepository.findByEmailGlobally.mockResolvedValue(makeUser({ passwordHash: null })),
      ],
      ['senha errada', () => passwordService.verify.mockResolvedValue(false)],
    ])('%s → NÃO carimba o último acesso', async (_nome, arranjo) => {
      arranjo();

      await usecase.execute('ana@acme.com', 'x');

      expect(userRepository.touchLastAccess).not.toHaveBeenCalled();
    });

    it('as quatro falhas são INDISTINGUÍVEIS entre si', async () => {
      // Enumeração de usuários: se qualquer uma delas devolvesse um corpo diferente, dava
      // para descobrir quem tem conta.
      const respostas = [];

      userRepository.findByEmailGlobally.mockResolvedValue(null);
      respostas.push(await usecase.execute('a@x.com', 'p'));

      userRepository.findByEmailGlobally.mockResolvedValue(makeUser({ status: 'disabled' }));
      respostas.push(await usecase.execute('a@x.com', 'p'));

      userRepository.findByEmailGlobally.mockResolvedValue(makeUser({ passwordHash: null }));
      respostas.push(await usecase.execute('a@x.com', 'p'));

      userRepository.findByEmailGlobally.mockResolvedValue(makeUser());
      passwordService.verify.mockResolvedValue(false);
      respostas.push(await usecase.execute('a@x.com', 'p'));

      for (const r of respostas) {
        expect(r).toEqual({ valid: false });
      }
    });
  });

  describe('flags efetivas', () => {
    it('customer-*: resolve as flags do próprio usuário e ignora o tenantId pedido', async () => {
      userRepository.findByEmailGlobally.mockResolvedValue(
        makeUser({ featureFlags: [{ name: 'personas_sinteticas', enable: true }] })
      );

      const resultado = await usecase.execute('ana@acme.com', 'senha-certa', 'outro-tenant');

      expect(resultado.user!.featureFlags).toMatchObject({ personas_sinteticas: true });
      expect(assignmentRepo.findByUserAndCustomer).not.toHaveBeenCalled();
    });

    it('`workspaces` sai ligada mesmo ausente do array — é default-on', async () => {
      // Vale registrar porque é assimétrico: uma flag ausente normalmente significa
      // desligada, e `workspaces` é a exceção. A Quali vem do cliente, não do
      // array: sai sempre que há cliente em contexto (ausente = ligada).
      userRepository.findByEmailGlobally.mockResolvedValue(makeUser({ featureFlags: [] }));

      const resultado = await usecase.execute('ana@acme.com', 'senha-certa');

      expect(resultado.user!.featureFlags).toEqual({ workspaces: true, pesquisa_quali: true });
    });

    it('flag gravada como enable:false vence o default-on', async () => {
      userRepository.findByEmailGlobally.mockResolvedValue(
        makeUser({ featureFlags: [{ name: 'workspaces', enable: false }] })
      );

      const resultado = await usecase.execute('ana@acme.com', 'senha-certa');

      expect(resultado.user!.featureFlags).toEqual({ workspaces: false, pesquisa_quali: true });
    });

    it('mjv-* sem tenantId: usa as flags do próprio usuário como baseline', async () => {
      userRepository.findByEmailGlobally.mockResolvedValue(
        makeUser({ appRole: 'mjv-admin', featureFlags: [{ name: 'aira_insights', enable: true }] })
      );

      const resultado = await usecase.execute('bruno@mjv.com', 'senha-certa');

      expect(resultado.user!.featureFlags).toMatchObject({ aira_insights: true });
      expect(assignmentRepo.findByUserAndCustomer).not.toHaveBeenCalled();
    });

    it('mjv-* COM tenantId e assignment: herda as flags do cliente', async () => {
      userRepository.findByEmailGlobally.mockResolvedValue(makeUser({ appRole: 'mjv-member' }));
      assignmentRepo.findByUserAndCustomer.mockResolvedValue({
        featureFlags: [{ name: 'radar_trends', enable: true }],
      });

      const resultado = await usecase.execute('bruno@mjv.com', 'senha-certa', 'tenant-9');

      expect(assignmentRepo.findByUserAndCustomer).toHaveBeenCalledWith('user-1', 'tenant-9');
      expect(resultado.user!.featureFlags).toMatchObject({ radar_trends: true });
    });

    it('mjv-* COM tenantId e SEM assignment: não vaza flag de cliente alheio', async () => {
      userRepository.findByEmailGlobally.mockResolvedValue(
        makeUser({ appRole: 'mjv-member', featureFlags: [{ name: 'aira_insights', enable: true }] })
      );
      assignmentRepo.findByUserAndCustomer.mockResolvedValue(null);

      const resultado = await usecase.execute('bruno@mjv.com', 'senha-certa', 'tenant-alheio');

      expect(resultado.valid).toBe(true);
      expect(resultado.user).not.toHaveProperty('featureFlags');
    });

    it('perfil fora de customer-*/mjv-*/admin sai sem flags', async () => {
      userRepository.findByEmailGlobally.mockResolvedValue(makeUser({ appRole: 'externo' }));

      const resultado = await usecase.execute('x@acme.com', 'senha-certa');

      expect(resultado.user).not.toHaveProperty('featureFlags');
    });
  });

  // Ferramentas só no tenant: o fio para o api-auth leva as tools do cliente,
  // sem a flag do usuário, e a flag do usuário sem o tenant por cima.
  it('o AppUser carrega tenantTools', async () => {
    userRepository.findByEmailGlobally.mockResolvedValue(
      makeUser({ featureFlags: [{ name: 'ai_squad', enable: false }] })
    );

    const resultado = await usecase.execute('ana@acme.com', 'senha-certa');

    expect(resultado.user!.tenantTools).toEqual(TOOLS_DO_TENANT);
    expect(resultado.user!.featureFlags).toMatchObject({ ai_squad: false });
  });
});

describe('toAppUser', () => {
  it('projeta exatamente os sete campos públicos', () => {
    const projetado = toAppUser(makeUser() as never);

    expect(Object.keys(projetado).sort()).toEqual([
      'appRole',
      'avatarUrl',
      'email',
      'id',
      'name',
      'status',
      'tenantId',
    ]);
  });

  it('descarta qualquer campo extra que chegue do banco', () => {
    const projetado = toAppUser(
      makeUser({ passwordHash: 'segredo', mfaSecret: 'outro-segredo' }) as never
    );

    expect(projetado).not.toHaveProperty('passwordHash');
    expect(projetado).not.toHaveProperty('mfaSecret');
  });
});

describe('FindUserByEmailUseCase', () => {
  let userRepository: any;
  let assignmentRepo: any;
  let usecase: FindUserByEmailUseCase;

  beforeEach(() => {
    userRepository = { findByEmailGlobally: vi.fn().mockResolvedValue(makeUser()) };
    assignmentRepo = { findByUserAndCustomer: vi.fn().mockResolvedValue(null) };

    usecase = new FindUserByEmailUseCase(
      userRepository as UserRepository,
      assignmentRepo as MjvAssignmentRepository,
      fakeTenantTools(TOOLS_DO_TENANT),
    );
  });

  it('devolve a projeção pública do usuário', async () => {
    const usuario = await usecase.execute('ana@acme.com');

    expect(usuario).toMatchObject({ id: 'user-1', email: 'ana@acme.com' });
    expect(usuario).not.toHaveProperty('passwordHash');
  });

  it('o AppUser carrega tenantTools', async () => {
    const usuario = await usecase.execute('ana@acme.com');

    expect(usuario.tenantTools).toEqual(TOOLS_DO_TENANT);
  });

  it('lança NotFoundError quando o e-mail não existe', async () => {
    userRepository.findByEmailGlobally.mockResolvedValue(null);

    await expect(usecase.execute('ninguem@acme.com')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('a NotFoundError responde 404', async () => {
    userRepository.findByEmailGlobally.mockResolvedValue(null);

    await expect(usecase.execute('ninguem@acme.com')).rejects.toMatchObject({ httpStatus: 404 });
  });

  it('resolve as flags do cliente quando mjv-* pede um tenant onde tem assignment', async () => {
    userRepository.findByEmailGlobally.mockResolvedValue(makeUser({ appRole: 'mjv-admin' }));
    assignmentRepo.findByUserAndCustomer.mockResolvedValue({
      featureFlags: [{ name: 'pesquisa_quali', enable: true }],
    });

    const usuario = await usecase.execute('bruno@mjv.com', 'tenant-9');

    expect(usuario.featureFlags).toMatchObject({ pesquisa_quali: true });
  });

  // 21/09/2026 — este teste dizia o contrário ("não vaza flags quando o mjv-*
  // não tem assignment"), e o `{}` que ele fixava era o defeito: o mjv-admin
  // não tem atribuição em cliente NENHUM, então esse era o caminho normal dele,
  // e ausência de chave vale LIGADA no front. A sidebar mostrava as tools de um
  // cliente que não as tem. O recorte por papel está no use case.
  it('mjv-admin sem assignment resolve pelos tetos do cliente, não por {}', async () => {
    userRepository.findByEmailGlobally.mockResolvedValue(makeUser({ appRole: 'mjv-admin' }));
    assignmentRepo.findByUserAndCustomer.mockResolvedValue(null);

    const usuario = await usecase.execute('bruno@mjv.com', 'tenant-alheio');

    expect(usuario).toHaveProperty('featureFlags');
  });

  it('mjv-member sem assignment continua sem flags — a atribuição é a concessão', async () => {
    userRepository.findByEmailGlobally.mockResolvedValue(makeUser({ appRole: 'mjv-member' }));
    assignmentRepo.findByUserAndCustomer.mockResolvedValue(null);

    const usuario = await usecase.execute('bruno@mjv.com', 'tenant-alheio');

    expect(usuario).not.toHaveProperty('featureFlags');
  });
});
