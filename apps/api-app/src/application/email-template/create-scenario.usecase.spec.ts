import { EmailScenario } from '../../domain/email-template';
import type { EmailScenarioRepository } from '../../domain/email-template';
import { ScenarioIdInvalidError, ScenarioIdTakenError } from '../../domain/errors';
import { CreateScenarioUseCase } from './create-scenario.usecase';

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

describe('CreateScenarioUseCase', () => {
  let useCase: CreateScenarioUseCase;
  let scenarioRepo: InMemoryEmailScenarioRepository;

  beforeEach(() => {
    scenarioRepo = new InMemoryEmailScenarioRepository();
    useCase = new CreateScenarioUseCase(scenarioRepo);
  });

  it('cria cenário custom com ID válido', async () => {
    const result = await useCase.execute({
      id: 'aviso.manutencao',
      label: 'Aviso de manutenção',
      section: 'notifications',
      applicableProfiles: ['customer-admin'],
    });

    expect(result.id).toBe('aviso.manutencao');
    expect(await scenarioRepo.existsById('aviso.manutencao')).toBe(true);
  });

  it('cenário criado é marcado como custom', async () => {
    await useCase.execute({
      id: 'aviso.manutencao',
      label: 'Aviso',
      section: 'notifications',
      applicableProfiles: ['customer-admin'],
    });

    const saved = await scenarioRepo.findById('aviso.manutencao');
    expect(saved?.isCustom).toBe(true);
  });

  it('cenário criado começa com paused false', async () => {
    await useCase.execute({
      id: 'aviso.manutencao',
      label: 'Aviso',
      section: 'notifications',
      applicableProfiles: ['customer-admin'],
    });

    const saved = await scenarioRepo.findById('aviso.manutencao');
    expect(saved?.paused).toBe(false);
  });

  it('lança ScenarioIdInvalidError para ID com caracteres inválidos', async () => {
    await expect(
      useCase.execute({
        id: 'ID Inválido!',
        label: 'X',
        section: 'notifications',
        applicableProfiles: ['customer-admin'],
      }),
    ).rejects.toThrow(ScenarioIdInvalidError);
  });

  it('lança ScenarioIdInvalidError para ID com letras maiúsculas', async () => {
    await expect(
      useCase.execute({
        id: 'Aviso.Manutencao',
        label: 'X',
        section: 'notifications',
        applicableProfiles: ['customer-admin'],
      }),
    ).rejects.toThrow(ScenarioIdInvalidError);
  });

  it('lança ScenarioIdInvalidError para ID acima de 32 caracteres', async () => {
    await expect(
      useCase.execute({
        id: 'a'.repeat(33),
        label: 'X',
        section: 'notifications',
        applicableProfiles: ['customer-admin'],
      }),
    ).rejects.toThrow(ScenarioIdInvalidError);
  });

  it('lança ScenarioIdTakenError se ID já existe (ativo)', async () => {
    const existing = EmailScenario.reconstitute({
      id: 'aviso.manutencao',
      label: 'X',
      section: 'notifications',
      applicableProfiles: ['customer-admin'],
      paused: false,
      isCustom: true,
      deletedAt: null,
    });
    await scenarioRepo.save(existing);

    await expect(
      useCase.execute({
        id: 'aviso.manutencao',
        label: 'Y',
        section: 'notifications',
        applicableProfiles: ['customer-admin'],
      }),
    ).rejects.toThrow(ScenarioIdTakenError);
  });

  it('lança ScenarioIdTakenError se ID já existe com soft delete (inclui deletados)', async () => {
    const deleted = EmailScenario.reconstitute({
      id: 'aviso.manutencao',
      label: 'X',
      section: 'notifications',
      applicableProfiles: ['customer-admin'],
      paused: false,
      isCustom: false,
      deletedAt: new Date(),
    });
    await scenarioRepo.save(deleted);

    await expect(
      useCase.execute({
        id: 'aviso.manutencao',
        label: 'Y',
        section: 'notifications',
        applicableProfiles: ['customer-admin'],
      }),
    ).rejects.toThrow(ScenarioIdTakenError);
  });

  it('aceita ID com pontos, hífens e underscores', async () => {
    const result = await useCase.execute({
      id: 'auth.password_reset-v2',
      label: 'Reset',
      section: 'security',
      applicableProfiles: ['customer-admin'],
    });

    expect(result.id).toBe('auth.password_reset-v2');
  });
});
