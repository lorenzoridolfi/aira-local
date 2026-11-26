import crypto from 'node:crypto';
import { CustomerNameRequiredError } from './customer-account.errors';
import type { TenantToolsSettings } from '../shared/tenant-tools.types';
import type { TenantCapacityLimits } from '../shared/tenant-capacity.types';

export type CustomerStatus = 'trial' | 'active' | 'disabled';

export interface CustomerAddress {
  cep?: string;
  street?: string;
  number?: string;
  complement?: string;
  district?: string;
  city?: string;
  state?: string;
}

export interface CustomerAccountProps {
  id: string;
  name: string;
  slug: string;
  status: CustomerStatus;
  planId: string | null;
  disabledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  // Identidade
  legalName?: string | null;
  tradeName?: string | null;
  cnpj?: string | null;
  // Contato
  contactEmail?: string | null;
  phone?: string | null;
  website?: string | null;
  // Endereço
  address?: CustomerAddress | null;
  // Ferramentas habilitadas para o tenant
  toolsEnabled?: TenantToolsSettings | null;
  // Tetos de uso do tenant (null = ilimitado)
  capacityLimits?: TenantCapacityLimits | null;
  // Computed on list queries — not persisted, populated by the repository.
  memberCount?: number;
  seatsLimit?: number | null;
}

export class CustomerAccount {
  private constructor(private readonly props: CustomerAccountProps) {}

  static create(input: { name: string }): CustomerAccount {
    if (!input.name || input.name.trim().length === 0) {
      throw new CustomerNameRequiredError();
    }
    const now = new Date();
    const name = input.name.trim();
    return new CustomerAccount({
      id: crypto.randomUUID(),
      name,
      slug: CustomerAccount.slugify(name),
      status: 'trial',
      planId: null,
      disabledAt: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  static reconstitute(props: CustomerAccountProps): CustomerAccount {
    return new CustomerAccount(props);
  }

  updateDetails(input: {
    name?: string;
    legalName?: string | null;
    tradeName?: string | null;
    cnpj?: string | null;
    contactEmail?: string | null;
    phone?: string | null;
    website?: string | null;
    address?: CustomerAddress | null;
  }): void {
    if (input.name !== undefined) {
      if (!input.name || input.name.trim().length === 0) throw new CustomerNameRequiredError();
      this.props.name = input.name.trim();
    }
    if (input.legalName !== undefined) this.props.legalName = input.legalName;
    if (input.tradeName !== undefined) this.props.tradeName = input.tradeName;
    if (input.cnpj !== undefined) this.props.cnpj = input.cnpj;
    if (input.contactEmail !== undefined) this.props.contactEmail = input.contactEmail;
    if (input.phone !== undefined) this.props.phone = input.phone;
    if (input.website !== undefined) this.props.website = input.website;
    if (input.address !== undefined) this.props.address = input.address;
    this.props.updatedAt = new Date();
  }

  updateTools(toolsEnabled: TenantToolsSettings): void {
    this.props.toolsEnabled = toolsEnabled;
    this.props.updatedAt = new Date();
  }

  updateCapacity(capacityLimits: TenantCapacityLimits): void {
    this.props.capacityLimits = capacityLimits;
    this.props.updatedAt = new Date();
  }

  /** @deprecated Use updateDetails({ name }) */
  rename(name: string): void {
    this.updateDetails({ name });
  }

  assignPlan(planId: string): void {
    this.props.planId = planId;
    this.props.status = 'active';
    this.props.updatedAt = new Date();
  }

  disable(): void {
    this.props.status = 'disabled';
    this.props.disabledAt = new Date();
    this.props.updatedAt = new Date();
  }

  /** A volta do pausado: `active` com plano, `trial` sem ele, como o `assignPlan` deixaria. */
  enable(): void {
    this.props.status = this.props.planId ? 'active' : 'trial';
    this.props.disabledAt = null;
    this.props.updatedAt = new Date();
  }

  withSlugSuffix(suffix: number): CustomerAccount {
    return CustomerAccount.reconstitute({
      ...this.props,
      slug: `${this.props.slug}-${suffix}`,
    });
  }

  get id() { return this.props.id; }
  get name() { return this.props.name; }
  get slug() { return this.props.slug; }
  get status() { return this.props.status; }
  get planId() { return this.props.planId; }
  get disabledAt() { return this.props.disabledAt; }
  get createdAt() { return this.props.createdAt; }
  get updatedAt() { return this.props.updatedAt; }
  get toolsEnabled() { return this.props.toolsEnabled ?? null; }
  get capacityLimits() { return this.props.capacityLimits ?? null; }

  toProps(): CustomerAccountProps {
    return { ...this.props };
  }

  private static slugify(name: string): string {
    return name
      .toLowerCase()
      .trim()
      .normalize('NFD')
      .replaceAll(/[̀-ͯ]/g, '')
      .replaceAll(/[^a-z0-9]+/g, '-')
      .replaceAll(/(^-)|(-$)/g, '');
  }
}
