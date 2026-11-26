import crypto from 'node:crypto';
import type { FeatureFlag } from '../shared/feature-flag.types';

export interface MjvAssignmentProps {
  id: string;
  mjvUserId: string;
  customerId: string;
  assignedAt: Date;
  featureFlags: FeatureFlag[] | null;
}

export class MjvAssignment {
  private constructor(private readonly props: MjvAssignmentProps) {}

  static create(input: { mjvUserId: string; customerId: string }): MjvAssignment {
    return new MjvAssignment({
      id: crypto.randomUUID(),
      mjvUserId: input.mjvUserId,
      customerId: input.customerId,
      assignedAt: new Date(),
      featureFlags: null,
    });
  }

  static reconstitute(props: MjvAssignmentProps): MjvAssignment {
    return new MjvAssignment(props);
  }

  get id() { return this.props.id; }
  get mjvUserId() { return this.props.mjvUserId; }
  get customerId() { return this.props.customerId; }
  get assignedAt() { return this.props.assignedAt; }
  get featureFlags() { return this.props.featureFlags; }

  updateFeatureFlags(flags: FeatureFlag[]): void {
    this.props.featureFlags = flags;
  }

  /** Tira a flag do array. Usado para apagar o nome legado quando a chave
   *  da tool passa a ser gravada — duas entradas para a mesma tool seriam
   *  duas verdades. */
  removeFeatureFlag(name: string): void {
    const current = this.props.featureFlags;
    if (!current?.some((f) => f.name === name)) return;
    this.props.featureFlags = current.filter((f) => f.name !== name);
  }

  setFeatureFlag(name: string, enable: boolean): void {
    const current = this.props.featureFlags ?? [];
    const idx = current.findIndex((f) => f.name === name);
    if (idx >= 0) {
      this.props.featureFlags = current.map((f) =>
        f.name === name ? { name, enable } : f,
      );
    } else {
      this.props.featureFlags = [...current, { name, enable }];
    }
  }

  toProps(): MjvAssignmentProps {
    return { ...this.props };
  }
}
