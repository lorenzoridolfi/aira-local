import { ListPlansUseCase } from '../list-plans.usecase';
import { PlanRepository } from '../../../domain/plan/plan.repository';
import { Plan } from '../../../domain/plan/plan.entity';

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

describe('ListPlansUseCase', () => {
  let useCase: ListPlansUseCase;
  let repo: InMemoryPlanRepository;

  beforeEach(() => {
    repo = new InMemoryPlanRepository();
    useCase = new ListPlansUseCase(repo);
  });

  it('deve retornar lista vazia quando não há planos', async () => {
    const result = await useCase.execute();

    expect(result).toHaveLength(0);
  });

  it('deve retornar array com campo isTrial para cada plano', async () => {
    await repo.save(Plan.create({ name: 'Basic', seats: 5, tokens: 1000, storageGb: 10 }));
    await repo.save(
      Plan.create({ name: 'Trial', seats: 3, tokens: 500, storageGb: 5, trialDays: 14 }),
    );

    const result = await useCase.execute();

    expect(result).toHaveLength(2);

    const basic = result.find((p) => p.name === 'Basic')!;
    expect(basic.isTrial).toBe(false);
    expect(basic.id).toBeDefined();
    expect(basic.seats).toBe(5);

    const trial = result.find((p) => p.name === 'Trial')!;
    expect(trial.isTrial).toBe(true);
    expect(trial.trialDays).toBe(14);
  });
});
