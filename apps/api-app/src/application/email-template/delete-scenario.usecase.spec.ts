import { EmailScenario } from '../../domain/email-template';
import type { EmailScenarioRepository } from '../../domain/email-template';
import { ScenarioNotFoundError } from '../../domain/errors';
import { DeleteScenarioUseCase } from './delete-scenario.usecase';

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

describe('DeleteScenarioUseCase', () => {
  let useCase: DeleteScenarioUseCase;
  let scenarioRepo: InMemoryEmailScenarioRepository;

  beforeEach(() => {
    scenarioRepo = new InMemoryEmailScenarioRepository();
    useCase = new DeleteScenarioUseCase(scenarioRepo);
  });

  it('deleta fisicamente cenário custom', async () => {
    const scenario = EmailScenario.reconstitute({
      id: 'aviso.manutencao',
      label: 'Aviso',
      section: 'notifications',
      applicableProfiles: ['customer-admin'],
      paused: false,
      isCustom: true,
      deletedAt: null,
    });
    await scenarioRepo.save(scenario);

    await useCase.execute({ id: 'aviso.manutencao' });

    expect(await scenarioRepo.existsById('aviso.manutencao')).toBe(false);
  });

  it('faz soft delete em cenário não-custom', async () => {
    const scenario = EmailScenario.reconstitute({
      id: 'auth.password.reset',
      label: 'Reset',
      section: 'security',
      applicableProfiles: ['customer-admin'],
      paused: false,
      isCustom: false,
      deletedAt: null,
    });
    await scenarioRepo.save(scenario);

    await useCase.execute({ id: 'auth.password.reset' });

    // permanece no store mas com deletedAt preenchido
    const record = await scenarioRepo.findById('auth.password.reset');
    expect(record?.deletedAt).not.toBeNull();
  });

  it('lança ScenarioNotFoundError se ID não existe', async () => {
    await expect(
      useCase.execute({ id: 'nao.existe' }),
    ).rejects.toThrow(ScenarioNotFoundError);
  });

  it('lança ScenarioNotFoundError se cenário já foi soft-deletado', async () => {
    const scenario = EmailScenario.reconstitute({
      id: 'auth.password.reset',
      label: 'Reset',
      section: 'security',
      applicableProfiles: ['customer-admin'],
      paused: false,
      isCustom: false,
      deletedAt: new Date(),
    });
    await scenarioRepo.save(scenario);

    await expect(
      useCase.execute({ id: 'auth.password.reset' }),
    ).rejects.toThrow(ScenarioNotFoundError);
  });
});
