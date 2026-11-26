import { EmailMessage, EmailScenario } from '../../domain/email-template';
import type { EmailMessageRepository, EmailScenarioRepository } from '../../domain/email-template';
import { LocaleInvalidError, ScenarioNotFoundError } from '../../domain/errors';
import { ResetMessageUseCase } from './reset-message.usecase';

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

describe('ResetMessageUseCase', () => {
  let useCase: ResetMessageUseCase;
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
    useCase = new ResetMessageUseCase(scenarioRepo, messageRepo);
  });

  it('remove override existente', async () => {
    await scenarioRepo.save(makeScenario());

    const message = EmailMessage.create({
      scenarioId: 'auth.password.reset',
      locale: 'pt-BR',
      subject: 'Customizado',
      bodyHtml: '<p>Custom</p>',
      ctaLabel: 'CTA',
    });
    await messageRepo.save(message);

    await useCase.execute({ scenarioId: 'auth.password.reset', locale: 'pt-BR' });

    const found = await messageRepo.findByScenarioAndLocale('auth.password.reset', 'pt-BR');
    expect(found).toBeNull();
  });

  it('é idempotente — não lança erro quando não há override', async () => {
    await scenarioRepo.save(makeScenario());

    await expect(
      useCase.execute({ scenarioId: 'auth.password.reset', locale: 'pt-BR' }),
    ).resolves.toBeUndefined();
  });

  it('remove apenas o override do locale especificado', async () => {
    await scenarioRepo.save(makeScenario());

    const msgPtBr = EmailMessage.create({
      scenarioId: 'auth.password.reset',
      locale: 'pt-BR',
      subject: 'PT-BR',
      bodyHtml: '<p>PT</p>',
      ctaLabel: 'CTA PT',
    });
    const msgEn = EmailMessage.create({
      scenarioId: 'auth.password.reset',
      locale: 'en',
      subject: 'EN',
      bodyHtml: '<p>EN</p>',
      ctaLabel: 'CTA EN',
    });
    await messageRepo.save(msgPtBr);
    await messageRepo.save(msgEn);

    await useCase.execute({ scenarioId: 'auth.password.reset', locale: 'pt-BR' });

    expect(await messageRepo.findByScenarioAndLocale('auth.password.reset', 'pt-BR')).toBeNull();
    expect(await messageRepo.findByScenarioAndLocale('auth.password.reset', 'en')).not.toBeNull();
  });

  it('lança ScenarioNotFoundError se cenário não existe', async () => {
    await expect(
      useCase.execute({ scenarioId: 'nao.existe', locale: 'pt-BR' }),
    ).rejects.toThrow(ScenarioNotFoundError);
  });

  it('lança ScenarioNotFoundError se cenário foi soft-deletado', async () => {
    await scenarioRepo.save(makeScenario(new Date()));

    await expect(
      useCase.execute({ scenarioId: 'auth.password.reset', locale: 'pt-BR' }),
    ).rejects.toThrow(ScenarioNotFoundError);
  });

  it('lança LocaleInvalidError para locale inválido', async () => {
    await scenarioRepo.save(makeScenario());

    await expect(
      useCase.execute({ scenarioId: 'auth.password.reset', locale: 'ja' }),
    ).rejects.toThrow(LocaleInvalidError);
  });
});
