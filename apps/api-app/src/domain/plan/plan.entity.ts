import crypto from 'node:crypto';
import { PlanNameRequiredError, PlanInvalidFieldError } from './plan.errors';

export interface PlanProps {
  id: string;
  name: string;
  seats: number;
  tokens: number;
  storageGb: number;
  trialDays: number | null;
  monthlyPrice: number | null;
  yearlyPrice: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PlanUpdateInput {
  name?: string;
  seats?: number;
  tokens?: number;
  storageGb?: number;
  trialDays?: number | null;
  monthlyPrice?: number | null;
  yearlyPrice?: number | null;
}

export class Plan {
  private constructor(private readonly props: PlanProps) {}

  static create(input: {
    name: string;
    seats: number;
    tokens: number;
    storageGb: number;
    trialDays?: number;
    monthlyPrice?: number;
    yearlyPrice?: number;
  }): Plan {
    if (!input.name || input.name.trim().length === 0) throw new PlanNameRequiredError();
    if (input.seats <= 0) throw new PlanInvalidFieldError('seats deve ser maior que zero');
    if (input.tokens <= 0) throw new PlanInvalidFieldError('tokens deve ser maior que zero');
    if (input.storageGb <= 0) throw new PlanInvalidFieldError('storageGb deve ser maior que zero');
    if (input.trialDays !== undefined && input.trialDays <= 0)
      throw new PlanInvalidFieldError('trialDays deve ser maior que zero');
    if (input.monthlyPrice !== undefined && input.monthlyPrice < 0)
      throw new PlanInvalidFieldError('monthlyPrice não pode ser negativo');
    if (input.yearlyPrice !== undefined && input.yearlyPrice < 0)
      throw new PlanInvalidFieldError('yearlyPrice não pode ser negativo');

    const now = new Date();
    return new Plan({
      id: crypto.randomUUID(),
      name: input.name.trim(),
      seats: input.seats,
      tokens: input.tokens,
      storageGb: input.storageGb,
      trialDays: input.trialDays ?? null,
      monthlyPrice: input.monthlyPrice ?? null,
      yearlyPrice: input.yearlyPrice ?? null,
      createdAt: now,
      updatedAt: now,
    });
  }

  static reconstitute(props: PlanProps): Plan {
    return new Plan(props);
  }

  update(input: PlanUpdateInput): void {
    this.applyIdentityFields(input);
    this.applyLimitFields(input);
    this.applyPricingFields(input);
    this.props.updatedAt = new Date();
  }

  private applyIdentityFields(input: PlanUpdateInput): void {
    if (input.name !== undefined) {
      if (!input.name || input.name.trim().length === 0) throw new PlanNameRequiredError();
      this.props.name = input.name.trim();
    }
  }

  private applyLimitFields(input: PlanUpdateInput): void {
    if (input.seats !== undefined) {
      if (input.seats <= 0) throw new PlanInvalidFieldError('seats deve ser maior que zero');
      this.props.seats = input.seats;
    }
    if (input.tokens !== undefined) {
      if (input.tokens <= 0) throw new PlanInvalidFieldError('tokens deve ser maior que zero');
      this.props.tokens = input.tokens;
    }
    if (input.storageGb !== undefined) {
      if (input.storageGb <= 0) throw new PlanInvalidFieldError('storageGb deve ser maior que zero');
      this.props.storageGb = input.storageGb;
    }
  }

  private applyPricingFields(input: PlanUpdateInput): void {
    if (input.trialDays !== undefined) {
      if (input.trialDays !== null && input.trialDays <= 0)
        throw new PlanInvalidFieldError('trialDays deve ser maior que zero');
      this.props.trialDays = input.trialDays;
    }
    if (input.monthlyPrice !== undefined) {
      if (input.monthlyPrice !== null && input.monthlyPrice < 0)
        throw new PlanInvalidFieldError('monthlyPrice não pode ser negativo');
      this.props.monthlyPrice = input.monthlyPrice;
    }
    if (input.yearlyPrice !== undefined) {
      if (input.yearlyPrice !== null && input.yearlyPrice < 0)
        throw new PlanInvalidFieldError('yearlyPrice não pode ser negativo');
      this.props.yearlyPrice = input.yearlyPrice;
    }
  }

  get id() { return this.props.id; }
  get name() { return this.props.name; }
  get seats() { return this.props.seats; }
  get tokens() { return this.props.tokens; }
  get storageGb() { return this.props.storageGb; }
  get trialDays() { return this.props.trialDays; }
  get monthlyPrice() { return this.props.monthlyPrice; }
  get yearlyPrice() { return this.props.yearlyPrice; }
  get isTrial() { return this.props.trialDays !== null; }
  get createdAt() { return this.props.createdAt; }
  get updatedAt() { return this.props.updatedAt; }

  toProps(): PlanProps {
    return { ...this.props };
  }
}
