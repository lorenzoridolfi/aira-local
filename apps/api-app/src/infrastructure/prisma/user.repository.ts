import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service';
import type { FeatureFlag } from '../../domain/shared/feature-flag.types';
import { defaultOffFeatureFlags } from '../../domain/shared/feature-flags';
import { isMjvEmail } from '../../domain/shared/mjv-domain';

export interface UpsertUserParams {
  keycloakId: string;
  email: string;
  name: string;
  appRole?: string;
  /** Foto do perfil Google. Ausente não apaga a já gravada. */
  avatarUrl?: string;
}

export interface UserRecord {
  id: string;
  keycloakId: string | null;
  email: string;
  name: string;
  tenantId: string;
  /** Preenchido só pelo `upsert` do SSO; demais criações não têm foto. */
  avatarUrl?: string | null;
}

/**
 * Registro de usuário para o contrato interno de autenticação (api-auth).
 * Inclui `passwordHash` deliberadamente — é consumido só pelo verify-credentials
 * e NUNCA deve vazar para respostas HTTP.
 */
export interface UserAuthRecord {
  id: string;
  email: string;
  name: string;
  appRole: string;
  tenantId: string;
  status: string;
  passwordHash: string | null;
  featureFlags: FeatureFlag[] | null;
  avatarUrl: string | null;
}

/**
 * Deriva o slug do tenant a partir do domínio do e-mail.
 * "user@mjv.com.br" → slug "mjv", name "mjv.com.br"
 */
function tenantFromEmail(email: string): { slug: string; name: string } {
  const domain = email.split('@')[1] ?? 'unknown';
  const slug = domain.split('.')[0] ?? domain;
  return { slug, name: domain };
}

@Injectable()
export class UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsert(params: UpsertUserParams): Promise<UserRecord> {
    const { slug, name } = tenantFromEmail(params.email);

    const tenant = await this.prisma.tenant.upsert({
      where: { slug },
      create: { name, slug },
      update: {},
    });

    return this.prisma.withTenant(tenant.id, async (tx) => {
      const existing = await tx.user.findFirst({
        where: { keycloakId: params.keycloakId },
      });

      if (existing) {
        await tx.user.update({
          where: { id: existing.id },
          data: {
            lastAccessAt: new Date(),
            ...(params.avatarUrl ? { avatarUrl: params.avatarUrl } : {}),
          },
        });
        return {
          id: existing.id,
          keycloakId: existing.keycloakId,
          email: existing.email,
          name: existing.name,
          tenantId: existing.tenantId,
          avatarUrl: params.avatarUrl ?? existing.avatarUrl,
        };
      }

      const created = await tx.user.create({
        data: {
          tenantId: tenant.id,
          keycloakId: params.keycloakId,
          email: params.email,
          name: params.name,
          appRole: params.appRole ?? 'mjv-member',
          avatarUrl: params.avatarUrl ?? null,
          lastAccessAt: new Date(),
          featureFlags: isMjvEmail(params.email)
            ? (defaultOffFeatureFlags() as unknown as Prisma.InputJsonValue)
            : undefined,
        },
      });

      return {
        id: created.id,
        keycloakId: created.keycloakId,
        email: created.email,
        name: created.name,
        tenantId: created.tenantId,
        avatarUrl: created.avatarUrl,
      };
    });
  }

  /**
   * Cria (ou reaproveita) um usuário interno MJV sem provedor de identidade.
   *
   * O tenant vem do domínio do e-mail — igual ao `upsert()` do login SSO — e não do
   * cliente que disparou o convite: um usuário MJV pertence à MJV, não ao cliente que
   * ele atende. O vínculo com o cliente é o `MjvAssignment`, gravado à parte.
   *
   * Idempotente por e-mail dentro do tenant: chamar de novo devolve `isNew: false`.
   */
  async createMjvUser(params: {
    email: string;
    name: string;
    role: string;
  }): Promise<{ record: UserRecord; isNew: boolean }> {
    const { slug, name } = tenantFromEmail(params.email);

    const tenant = await this.prisma.tenant.upsert({
      where: { slug },
      create: { name, slug },
      update: {},
    });

    return this.prisma.withTenant(tenant.id, async (tx) => {
      const existing = await tx.user.findFirst({
        where: { tenantId: tenant.id, email: params.email },
      });

      if (existing) {
        return {
          record: {
            id: existing.id,
            keycloakId: existing.keycloakId,
            email: existing.email,
            name: existing.name,
            tenantId: existing.tenantId,
          },
          isNew: false,
        };
      }

      const created = await tx.user.create({
        data: {
          tenantId: tenant.id,
          keycloakId: null,
          email: params.email,
          name: params.name,
          appRole: params.role,
          // Mesma paridade de flags do `upsert()` para e-mail MJV.
          featureFlags: isMjvEmail(params.email)
            ? (defaultOffFeatureFlags() as unknown as Prisma.InputJsonValue)
            : undefined,
        },
      });

      return {
        record: {
          id: created.id,
          keycloakId: created.keycloakId,
          email: created.email,
          name: created.name,
          tenantId: created.tenantId,
        },
        isNew: true,
      };
    });
  }

  /**
   * Busca um usuário por e-mail de forma global (cross-tenant) e traz o
   * `passwordHash`. A leitura é feita fora do contexto RLS (role dono da tabela,
   * sem FORCE ROW LEVEL SECURITY) — mesmo padrão usado em `createForTenant` para
   * o lookup por `keycloakId`. O e-mail é único por tenant; em caso de homônimo
   * cross-tenant, retorna o primeiro encontrado de forma determinística.
   */
  async findByEmailGlobally(email: string): Promise<UserAuthRecord | null> {
    const user = await this.prisma.user.findFirst({
      where: { email },
      orderBy: { createdAt: 'asc' },
    });

    if (!user) {
      return null;
    }

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      appRole: user.appRole,
      tenantId: user.tenantId,
      status: user.status,
      passwordHash: user.passwordHash,
      featureFlags: (user.featureFlags as FeatureFlag[] | null) ?? null,
      avatarUrl: user.avatarUrl,
    };
  }

  /**
   * Carimba o último acesso do usuário. Chamado pelo fluxo de autenticação por
   * credencial local e pelo `POST internal/users/:id/touch-access`, que o
   * api-auth aciona no login Google e em cada refresh. O `upsert()` só carimba
   * no PRIMEIRO login SSO: usuário existente nunca chega a ele.
   *
   * Fora do contexto RLS e por `id`, mesmo padrão (e mesmo motivo) de
   * `findByEmailGlobally` logo acima: quem autentica resolve o usuário ANTES de
   * conhecer o tenant, então exigir `withTenant` aqui inverteria a ordem do
   * fluxo. A escrita é por chave primária — não há alcance cross-tenant a
   * ganhar com contexto.
   *
   * `avatarUrl` vem só do login Google (foto atual do perfil) e é gravado na
   * mesma escrita; ausente, a foto já gravada fica como está.
   */
  async touchLastAccess(userId: string, avatarUrl?: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { lastAccessAt: new Date(), ...(avatarUrl ? { avatarUrl } : {}) },
    });
  }

  async createForTenant(params: {
    tenantId: string;
    keycloakId: string | null;
    email: string;
    name: string;
    role: string;
  }): Promise<{ record: UserRecord; isNew: boolean }> {
    // keycloakId é globalmente único — verificar fora do contexto RLS para evitar
    // violação de constraint quando o KC user já existe em outro tenant (ex: login SSO prévio).
    //
    // Com `keycloakId: null` (sem provedor de identidade) este lookup é PULADO: buscar por
    // `null` casaria com qualquer usuário ainda não provisionado e devolveria o usuário
    // errado como "já existe". A idempotência nesse caso fica por conta do fallback por
    // e-mail dentro do tenant, logo abaixo.
    const existingByKcId = params.keycloakId
      ? await this.prisma.user.findUnique({ where: { keycloakId: params.keycloakId } })
      : null;
    if (existingByKcId) {
      return {
        record: {
          id: existingByKcId.id,
          keycloakId: existingByKcId.keycloakId,
          email: existingByKcId.email,
          name: existingByKcId.name,
          tenantId: existingByKcId.tenantId,
        },
        isNew: false,
      };
    }

    return this.prisma.withTenant(params.tenantId, async (tx) => {
      const existingByEmail = await tx.user.findFirst({
        where: { tenantId: params.tenantId, email: params.email },
      });

      if (existingByEmail) {
        return {
          record: {
            id: existingByEmail.id,
            keycloakId: existingByEmail.keycloakId,
            email: existingByEmail.email,
            name: existingByEmail.name,
            tenantId: existingByEmail.tenantId,
          },
          isNew: false,
        };
      }

      const created = await tx.user.create({
        data: {
          tenantId: params.tenantId,
          keycloakId: params.keycloakId,
          email: params.email,
          name: params.name,
          appRole: params.role,
        },
      });

      return {
        record: {
          id: created.id,
          keycloakId: created.keycloakId,
          email: created.email,
          name: created.name,
          tenantId: created.tenantId,
        },
        isNew: true,
      };
    });
  }
}
