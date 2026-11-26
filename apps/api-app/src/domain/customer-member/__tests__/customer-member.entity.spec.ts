import { describe, it, expect } from 'vitest';
import { CustomerMember, CustomerMemberProps } from '../customer-member.entity';
import { MemberEmailInvalidError } from '../customer-member.errors';
import { FeatureFlag } from '../../shared/feature-flag.types';

function makeInput(overrides: Record<string, unknown> = {}) {
  return {
    tenantId: 'tenant-001',
    name: 'João Silva',
    email: 'joao@example.com',
    ...overrides,
  };
}

describe('CustomerMember Entity', () => {
  describe('create', () => {
    it('deve criar membro com status pending e keycloakId null', () => {
      const member = CustomerMember.create(makeInput());

      expect(member.status).toBe('pending');
      expect(member.keycloakId).toBeNull();
      expect(member.tenantId).toBe('tenant-001');
      expect(member.email).toBe('joao@example.com');
      expect(member.name).toBe('João Silva');
      expect(member.appRole).toBe('customer-member');
      expect(member.id).toBeDefined();
      expect(member.createdAt).toBeInstanceOf(Date);
    });

    it('deve lançar MemberEmailInvalidError para e-mail inválido', () => {
      expect(() => CustomerMember.create(makeInput({ email: 'invalido' }))).toThrow(
        MemberEmailInvalidError
      );

      expect(() => CustomerMember.create(makeInput({ email: '' }))).toThrow(
        MemberEmailInvalidError
      );

      expect(() => CustomerMember.create(makeInput({ email: 'sem@dominio' }))).toThrow(
        MemberEmailInvalidError
      );
    });
  });

  // T10 / typescript:S5852: a validação de e-mail deixou de ser regex com
  // quantificador ambíguo e virou split determinístico no `@`. Esta tabela é o
  // contrato de equivalência — foi conferida contra a regex antiga em 60.037
  // entradas (casos escritos + fuzz) com ZERO divergências. Os dois últimos
  // aceitos são contraintuitivos de propósito: a regex antiga os aceitava, e
  // preservar isso é o ponto.
  it.each([
    'joao@example.com',
    'a@b.co',
    'x.y@z.com',
    'user+tag@sub.domain.org',
    'UPPER@EXAMPLE.COM',
    'joao@exemplo.com.br',
    "o'brien@mail.com",
    '123@456.789',
    'a@b.c.d.e',
    'a@.b.com',
    'a@b..com',
  ])('aceita %s', (email) => {
    expect(() => CustomerMember.create(makeInput({ email }))).not.toThrow();
  });

  it.each([
    'invalido',
    '',
    'sem@dominio',
    '@dominio.com',
    'joao@',
    'joao@.com',
    'joao@com.',
    'a b@c.com',
    'a@b c.com',
    'a@@b.com',
    'a@b@c.com',
    'a@b.com ',
    ' a@b.com',
    'a@b.',
    '@',
  ])('rejeita %s', (email) => {
    expect(() => CustomerMember.create(makeInput({ email }))).toThrow();
  });

  describe('remove', () => {
    it('deve setar status para removed e preencher disabledAt', () => {
      const member = CustomerMember.create(makeInput());

      member.remove();

      expect(member.status).toBe('removed');
      expect(member.disabledAt).toBeInstanceOf(Date);
    });

    it('deve ser idempotente ao chamar remove duas vezes', () => {
      const member = CustomerMember.create(makeInput());

      member.remove();
      const firstDisabledAt = member.disabledAt;

      expect(() => member.remove()).not.toThrow();
      expect(member.status).toBe('removed');
      expect(member.disabledAt).toBeInstanceOf(Date);
      // disabledAt pode ser atualizado mas não deve lançar erro
    });
  });

  describe('disable', () => {
    it('deve setar status para disabled', () => {
      const member = CustomerMember.create(makeInput());

      member.disable();

      expect(member.status).toBe('disabled');
      expect(member.disabledAt).toBeInstanceOf(Date);
    });
  });

  describe('updateRole', () => {
    it('deve alterar appRole', () => {
      const member = CustomerMember.create(makeInput());

      member.updateRole('customer-admin');

      expect(member.appRole).toBe('customer-admin');
    });
  });

  describe('assignKeycloakId', () => {
    it('assignKeycloakId seta o keycloakId no membro', () => {
      const member = CustomerMember.create(makeInput());

      member.assignKeycloakId('kc-uuid-123');

      expect(member.keycloakId).toBe('kc-uuid-123');
    });

    it('assignKeycloakId atualiza updatedAt', () => {
      const member = CustomerMember.create(makeInput());
      const before = member.updatedAt;

      member.assignKeycloakId('kc-uuid-123');

      expect(member.updatedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    });
  });

  describe('updateFeatureFlags', () => {
    it('create() inicializa featureFlags como null', () => {
      const member = CustomerMember.create(makeInput());

      expect(member.featureFlags).toBeNull();
    });

    it('updateFeatureFlags() seta as flags corretamente', () => {
      const member = CustomerMember.create(makeInput());
      const flags: FeatureFlag[] = [
        { name: 'new-dashboard', enable: true },
        { name: 'beta-feature', enable: false },
      ];

      member.updateFeatureFlags(flags);

      expect(member.featureFlags).toEqual(flags);
    });

    it('updateFeatureFlags() atualiza updatedAt', () => {
      const member = CustomerMember.create(makeInput());
      const before = member.updatedAt;
      const flags: FeatureFlag[] = [{ name: 'new-dashboard', enable: true }];

      member.updateFeatureFlags(flags);

      expect(member.updatedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    });

    it('reconstitute() restaura featureFlags corretamente', () => {
      const flags: FeatureFlag[] = [{ name: 'new-dashboard', enable: true }];
      const props: CustomerMemberProps = {
        id: 'id-001',
        tenantId: 'tenant-001',
        email: 'joao@example.com',
        name: 'João Silva',
        appRole: 'customer-member',
        status: 'active',
        keycloakId: null,
        disabledAt: null,
        featureFlags: flags,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastAccessAt: null,
      };

      const member = CustomerMember.reconstitute(props);

      expect(member.featureFlags).toEqual(flags);
    });
  });

  // `lastAccessAt` é leitura pura neste agregado: entra por `reconstitute` (vindo
  // do banco) e sai pelo getter. Quem o ESCREVE é o fluxo de autenticação, via
  // `UserRepository.touchLastAccess` — nunca um método daqui.
  describe('lastAccessAt', () => {
    it('create() inicializa lastAccessAt como null — membro novo nunca acessou', () => {
      const member = CustomerMember.create(makeInput());

      expect(member.lastAccessAt).toBeNull();
    });

    it('reconstitute() preserva a data vinda do banco', () => {
      const acesso = new Date('2026-09-15T10:30:00Z');
      const props: CustomerMemberProps = {
        id: 'id-002',
        tenantId: 'tenant-001',
        email: 'joao@example.com',
        name: 'João Silva',
        appRole: 'customer-member',
        status: 'active',
        keycloakId: null,
        disabledAt: null,
        featureFlags: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastAccessAt: acesso,
      };

      expect(CustomerMember.reconstitute(props).lastAccessAt).toEqual(acesso);
    });

    it('reconstitute() preserva null — "nunca acessou", e não "convite pendente"', () => {
      const props: CustomerMemberProps = {
        id: 'id-003',
        tenantId: 'tenant-001',
        email: 'maria@example.com',
        name: 'Maria Souza',
        appRole: 'customer-member',
        status: 'active',
        keycloakId: null,
        disabledAt: null,
        featureFlags: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastAccessAt: null,
      };

      expect(CustomerMember.reconstitute(props).lastAccessAt).toBeNull();
    });

    it('mutações administrativas NÃO tocam o carimbo', () => {
      const acesso = new Date('2026-09-15T10:30:00Z');
      const member = CustomerMember.reconstitute({
        id: 'id-004',
        tenantId: 'tenant-001',
        email: 'ana@example.com',
        name: 'Ana Lima',
        appRole: 'customer-member',
        status: 'active',
        keycloakId: null,
        disabledAt: null,
        featureFlags: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastAccessAt: acesso,
      });

      member.updateRole('customer-admin');
      member.disable();
      member.enable();
      member.setFeatureFlag('Personas', true);

      expect(member.lastAccessAt).toEqual(acesso);
    });
  });

  describe('setFeatureFlag', () => {
    it('a partir de featureFlags null cria só a entrada informada', () => {
      const member = CustomerMember.create(makeInput());
      expect(member.featureFlags).toBeNull();

      member.setFeatureFlag('Personas', false);

      expect(member.featureFlags).toEqual([{ name: 'Personas', enable: false }]);
    });

    it('faz upsert preservando as demais flags', () => {
      const member = CustomerMember.create(makeInput());
      member.updateFeatureFlags([
        { name: 'Personas', enable: true },
        { name: 'Pesquisa Quali', enable: true },
      ]);

      member.setFeatureFlag('Personas', false);

      expect(member.featureFlags).toEqual([
        { name: 'Personas', enable: false },
        { name: 'Pesquisa Quali', enable: true },
      ]);
    });

    it('atualiza updatedAt', () => {
      const member = CustomerMember.create(makeInput());
      const before = member.updatedAt;

      member.setFeatureFlag('Personas', true);

      expect(member.updatedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    });
  });
});
