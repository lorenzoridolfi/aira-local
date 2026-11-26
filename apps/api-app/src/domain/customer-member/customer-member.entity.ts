import crypto from 'node:crypto';
import { MemberEmailInvalidError } from './customer-member.errors';
import { FeatureFlag } from '../shared/feature-flag.types';
import { isValidEmail } from '../shared/email';

export type MemberStatus = 'active' | 'pending' | 'disabled' | 'removed';

export interface CustomerMemberProps {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  appRole: string;
  status: MemberStatus;
  keycloakId: string | null;
  disabledAt: Date | null;
  featureFlags: FeatureFlag[] | null;
  createdAt: Date;
  updatedAt: Date;
  /**
   * Instante do último login. `null` = **nunca acessou**, e só isso — nunca
   * "convite pendente": desde a D-CLA-01 quem tem convite pendente não tem
   * linha em `users`, então não chega a virar um `CustomerMember`.
   *
   * ⚠️ **Somente leitura neste agregado.** Nenhum método de mutação o toca, e
   * `PrismaCustomerMemberRepository.save()` deliberadamente não o persiste:
   * quem grava é o fluxo de autenticação, por `UserRepository.touchLastAccess`.
   * Se o carimbo entrasse no `save()`, toda troca de papel ou desativação
   * apagaria o último acesso da pessoa.
   */
  lastAccessAt: Date | null;
}

export class CustomerMember {
  private constructor(private readonly props: CustomerMemberProps) {}

  static create(input: {
    tenantId: string;
    name: string;
    email: string;
    role?: string;
  }): CustomerMember {
    if (!CustomerMember.isValidEmail(input.email)) {
      throw new MemberEmailInvalidError();
    }
    const now = new Date();
    return new CustomerMember({
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      email: input.email.trim().toLowerCase(),
      name: input.name.trim(),
      appRole: input.role ?? 'customer-member',
      status: 'pending',
      keycloakId: null,
      disabledAt: null,
      featureFlags: null,
      createdAt: now,
      updatedAt: now,
      // Membro recém-criado nunca acessou. O primeiro login é um evento
      // posterior, e é ele quem preenche este campo.
      lastAccessAt: null,
    });
  }

  static reconstitute(props: CustomerMemberProps): CustomerMember {
    return new CustomerMember(props);
  }

  updateRole(role: string): void {
    this.props.appRole = role;
    this.props.updatedAt = new Date();
  }

  remove(): void {
    this.props.status = 'removed';
    this.props.disabledAt = new Date();
    this.props.updatedAt = new Date();
  }

  disable(): void {
    this.props.status = 'disabled';
    this.props.disabledAt = new Date();
    this.props.updatedAt = new Date();
  }

  enable(): void {
    this.props.status = 'active';
    this.props.disabledAt = null;
    this.props.updatedAt = new Date();
  }

  assignKeycloakId(keycloakId: string): void {
    this.props.keycloakId = keycloakId;
    this.props.updatedAt = new Date();
  }

  updateFeatureFlags(flags: FeatureFlag[]): void {
    this.props.featureFlags = flags;
    this.props.updatedAt = new Date();
  }

  /** Tira a flag do array. Usado para apagar o nome legado quando a chave
   *  da tool passa a ser gravada — duas entradas para a mesma tool seriam
   *  duas verdades. */
  removeFeatureFlag(name: string): void {
    const current = this.props.featureFlags;
    if (!current?.some((f) => f.name === name)) return;
    this.props.featureFlags = current.filter((f) => f.name !== name);
    this.props.updatedAt = new Date();
  }

  setFeatureFlag(name: string, enable: boolean): void {
    const current = this.props.featureFlags ?? [];
    const idx = current.findIndex((f) => f.name === name);
    if (idx >= 0) {
      this.props.featureFlags = current.map((f) => (f.name === name ? { name, enable } : f));
    } else {
      this.props.featureFlags = [...current, { name, enable }];
    }
    this.props.updatedAt = new Date();
  }

  get id() {
    return this.props.id;
  }
  get tenantId() {
    return this.props.tenantId;
  }
  get email() {
    return this.props.email;
  }
  get name() {
    return this.props.name;
  }
  get appRole() {
    return this.props.appRole;
  }
  get status() {
    return this.props.status;
  }
  get keycloakId() {
    return this.props.keycloakId;
  }
  get disabledAt() {
    return this.props.disabledAt;
  }
  get featureFlags() {
    return this.props.featureFlags;
  }
  get createdAt() {
    return this.props.createdAt;
  }
  get updatedAt() {
    return this.props.updatedAt;
  }
  get lastAccessAt() {
    return this.props.lastAccessAt;
  }

  toProps(): CustomerMemberProps {
    return { ...this.props };
  }

  /**
   * A implementação (e a medição contra ReDoS que a justifica) mora em
   * `domain/shared/email.ts` — `Invitation` usa a mesma regra. Este alias existe
   * só para não quebrar quem já chamava pela entidade.
   */
  private static isValidEmail(email: string): boolean {
    return isValidEmail(email);
  }
}
