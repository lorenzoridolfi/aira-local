import { EmailScenario } from '../../domain/email-template';
import type { EmailScenarioRepository } from '../../domain/email-template';
import { ScenarioNotFoundError } from '../../domain/errors';
import { UpdateScenarioUseCase } from './update-scenario.usecase';

class InMemoryEmailScenarioRepository implements EmailScenarioRepository {
  private store = new Map<string, EmailScenario>();

  async findAll(): Promise<EmailScenario[]> {
    return [...this.store.values()].filter((s) => s.deletedAt === null);
  }
  async findById(id: string): Promise<EmailScenario | null> {
    return this.store.get(id) ?? null;
  }
  async existsById(id: string): Promise<boolean> {
    return this.store.has(id);
  }
  async save(scenario: EmailScenario): Promise<void> {
    this.store.set(scenario.id, scenario);
  }
  async delete(id: string): Promise<void> {
    this.store.delete(id);
  }
}

describe('UpdateScenarioUseCase', () => {
  let useCase: UpdateScenarioUseCase;
  let scenarioRepo: InMemoryEmailScenarioRepository;

  const makeScenario = (overrides: Partial<{ paused: boolean; deletedAt: Date | null }> = {}) =>
    EmailScenario.reconstitute({
      id: 'auth.password.reset',
      label: 'Redefinição de senha',
      section: 'security',
      applicableProfiles: ['customer-admin'],
      paused: false,
      isCustom: false,
      deletedAt: null,
      ...overrides,
    });

  beforeEach(() => {
    scenarioRepo = new InMemoryEmailScenarioRepository();
    useCase = new UpdateScenarioUseCase(scenarioRepo);
  });

  it('pausa um cenário ativo', async () => {
    await scenarioRepo.save(makeScenario({ paused: false }));

    await useCase.execute({ id: 'auth.password.reset', paused: true });

    const updated = await scenarioRepo.findById('auth.password.reset');
    expect(updated?.paused).toBe(true);
  });

  it('reativa um cenário pausado', async () => {
    await scenarioRepo.save(makeScenario({ paused: true }));

    await useCase.execute({ id: 'auth.password.reset', paused: false });

    const updated = await scenarioRepo.findById('auth.password.reset');
    expect(updated?.paused).toBe(false);
  });

  it('lança ScenarioNotFoundError se ID não existe', async () => {
    await expect(
      useCase.execute({ id: 'nao.existe', paused: true }),
    ).rejects.toThrow(ScenarioNotFoundError);
  });

  it('lança ScenarioNotFoundError se cenário foi soft-deletado', async () => {
    await scenarioRepo.save(makeScenario({ deletedAt: new Date() }));

    await expect(
      useCase.execute({ id: 'auth.password.reset', paused: true }),
    ).rejects.toThrow(ScenarioNotFoundError);
  });

  it('pausa cenário já pausado de forma idempotente', async () => {
    await scenarioRepo.save(makeScenario({ paused: true }));

    await expect(
      useCase.execute({ id: 'auth.password.reset', paused: true }),
    ).resolves.toBeUndefined();

    const updated = await scenarioRepo.findById('auth.password.reset');
    expect(updated?.paused).toBe(true);
  });
});
