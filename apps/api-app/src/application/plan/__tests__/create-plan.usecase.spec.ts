import { CreatePlanUseCase } from '../create-plan.usecase';
import { PlanRepository } from '../../../domain/plan/plan.repository';
import { Plan } from '../../../domain/plan/plan.entity';
import { PlanNameRequiredError, PlanInvalidFieldError } from '../../../domain/plan/plan.errors';

class InMemoryPlanRepository implements PlanRepository {
  plans: Plan[] = [];

  async findAll(): Promise<Plan[]> {
    return [...this.plans];
  }

  async findById(id: string): Promise<Plan | null> {
    return this.plans.find((p) => p.id === id) ?? null;
  }

  async save(plan: Plan): Promise<void> {
    this.plans.push(plan);
  }
}

describe('CreatePlanUseCase', () => {
  let useCase: CreatePlanUseCase;
  let repo: InMemoryPlanRepository;

  beforeEach(() => {
    repo = new InMemoryPlanRepository();
    useCase = new CreatePlanUseCase(repo);
  });

  it('deve criar plano com campos válidos e retornar id', async () => {
    const result = await useCase.execute({
      name: 'Starter',
      seats: 5,
      tokens: 1000,
      storageGb: 10,
    });

    expect(result.id).toBeDefined();
    expect(repo.plans).toHaveLength(1);
    expect(repo.plans[0].name).toBe('Starter');
  });

  it('deve criar plano de trial com trialDays', async () => {
    const result = await useCase.execute({
      name: 'Trial Plan',
      seats: 3,
      tokens: 500,
      storageGb: 5,
      trialDays: 14,
    });

    expect(result.id).toBeDefined();
    expect(repo.plans[0].isTrial).toBe(true);
    expect(repo.plans[0].trialDays).toBe(14);
  });

  it('deve lançar PlanNameRequiredError quando nome é vazio', async () => {
    await expect(
      useCase.execute({ name: '', seats: 5, tokens: 1000, storageGb: 10 }),
    ).rejects.toThrow(PlanNameRequiredError);
  });

  it('deve lançar PlanInvalidFieldError quando seats é 0', async () => {
    await expect(
      useCase.execute({ name: 'Plan', seats: 0, tokens: 1000, storageGb: 10 }),
    ).rejects.toThrow(PlanInvalidFieldError);
  });

  it('deve lançar PlanInvalidFieldError quando tokens é 0', async () => {
    await expect(
      useCase.execute({ name: 'Plan', seats: 5, tokens: 0, storageGb: 10 }),
    ).rejects.toThrow(PlanInvalidFieldError);
  });

  it('deve lançar PlanInvalidFieldError quando storageGb é 0', async () => {
    await expect(
      useCase.execute({ name: 'Plan', seats: 5, tokens: 1000, storageGb: 0 }),
    ).rejects.toThrow(PlanInvalidFieldError);
  });
});
