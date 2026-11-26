import type { Plan } from './plan.entity';

export interface PlanRepository {
  findAll(): Promise<Plan[]>;
  findById(id: string): Promise<Plan | null>;
  save(plan: Plan): Promise<void>;
}

export const PLAN_REPOSITORY = Symbol('PlanRepository');
