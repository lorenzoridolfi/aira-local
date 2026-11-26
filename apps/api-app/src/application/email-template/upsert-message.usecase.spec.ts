import { EmailMessage, EmailScenario } from '../../domain/email-template';
import type { EmailMessageRepository, EmailScenarioRepository } from '../../domain/email-template';
import { LocaleInvalidError, ScenarioNotFoundError } from '../../domain/errors';
import { UpsertMessageUseCase } from './upsert-message.usecase';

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

class InMemoryEmailMessageRepository implements EmailMessageRepository {
  private store = new Map<string, EmailMessage>();
  private key = (s: string, l: string) => `${s}::${l}`;

  async findByScenarioAndLocale(s: string, l: string): Promise<EmailMessage | null> {
    return this.store.get(this.key(s, l)) ?? null;
  }
  async hasAnyOverride(scenarioId: string): Promise<boolean> {
    return [...this.store.keys()].some((k) => k.startsWith(`${scenarioId}::`));
  }
  async save(message: EmailMessage): Promise<void> {
    this.store.set(this.key(message.scenarioId, message.locale), message);
  }
  async delete(s: string, l: string): Promise<void> {
    this.store.delete(this.key(s, l));
  }
}

describe('UpsertMessageUseCase', () => {
  let useCase: UpsertMessageUseCase;
  let scenarioRepo: InMemoryEmailScenarioRepository;
  let messageRepo: InMemoryEmailMessageRepository;

  const makeScenario = (deletedAt: Date | null = null) =>
    EmailScenario.reconstitute({
      id: 'auth.password.reset',
      label: 'Reset',
      section: 'security',
      applicableProfiles: ['customer-admin'],
      paused: false,
      isCustom: false,
      deletedAt,
    });

  beforeEach(() => {
    scenarioRepo = new InMemoryEmailScenarioRepository();
    messageRepo = new InMemoryEmailMessageRepository();
    useCase = new UpsertMessageUseCase(scenarioRepo, messageRepo);
  });

  it('cria override para cenário existente', async () => {
    await scenarioRepo.save(makeScenario());

    await useCase.execute({
      scenarioId: 'auth.password.reset',
      locale: 'pt-BR',
      subject: 'Assunto customizado',
      bodyHtml: '<p>Corpo</p>',
      ctaLabel: 'Clique aqui',
    });

    const saved = await messageRepo.findByScenarioAndLocale('auth.password.reset', 'pt-BR');
    expect(saved).not.toBeNull();
    expect(saved?.subject).toBe('Assunto customizado');
  });

  it('sobrescreve override existente (upsert)', async () => {
    await scenarioRepo.save(makeScenario());

    await useCase.execute({
      scenarioId: 'auth.password.reset',
      locale: 'pt-BR',
      subject: 'Primeiro',
      bodyHtml: '<p>v1</p>',
      ctaLabel: 'CTA v1',
    });

    await useCase.execute({
      scenarioId: 'auth.password.reset',
      locale: 'pt-BR',
      subject: 'Segundo',
      bodyHtml: '<p>v2</p>',
      ctaLabel: 'CTA v2',
    });

    const saved = await messageRepo.findByScenarioAndLocale('auth.password.reset', 'pt-BR');
    expect(saved?.subject).toBe('Segundo');
  });

  it('aceita os 3 locales válidos', async () => {
    await scenarioRepo.save(makeScenario());

    for (const locale of ['pt-BR', 'en', 'es'] as const) {
      await expect(
        useCase.execute({
          scenarioId: 'auth.password.reset',
          locale,
          subject: `Subject ${locale}`,
          bodyHtml: '<p>Body</p>',
          ctaLabel: 'CTA',
        }),
      ).resolves.toBeUndefined();
    }
  });

  it('lança LocaleInvalidError para locale inválido', async () => {
    await scenarioRepo.save(makeScenario());

    await expect(
      useCase.execute({
        scenarioId: 'auth.password.reset',
        locale: 'fr',
        subject: 'S',
        bodyHtml: '<p>B</p>',
        ctaLabel: 'C',
      }),
    ).rejects.toThrow(LocaleInvalidError);
  });

  it('lança ScenarioNotFoundError se cenário não existe', async () => {
    await expect(
      useCase.execute({
        scenarioId: 'nao.existe',
        locale: 'pt-BR',
        subject: 'S',
        bodyHtml: '<p>B</p>',
        ctaLabel: 'C',
      }),
    ).rejects.toThrow(ScenarioNotFoundError);
  });

  it('lança ScenarioNotFoundError se cenário foi soft-deletado', async () => {
    await scenarioRepo.save(makeScenario(new Date()));

    await expect(
      useCase.execute({
        scenarioId: 'auth.password.reset',
        locale: 'pt-BR',
        subject: 'S',
        bodyHtml: '<p>B</p>',
        ctaLabel: 'C',
      }),
    ).rejects.toThrow(ScenarioNotFoundError);
  });
});
