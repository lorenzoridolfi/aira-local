import { EmailMessage, EmailScenario } from '../../domain/email-template';
import type { EmailMessageRepository, EmailScenarioRepository } from '../../domain/email-template';
import { ListScenariosUseCase } from './list-scenarios.usecase';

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

describe('ListScenariosUseCase', () => {
  let useCase: ListScenariosUseCase;
  let scenarioRepo: InMemoryEmailScenarioRepository;
  let messageRepo: InMemoryEmailMessageRepository;

  beforeEach(() => {
    scenarioRepo = new InMemoryEmailScenarioRepository();
    messageRepo = new InMemoryEmailMessageRepository();
    useCase = new ListScenariosUseCase(scenarioRepo, messageRepo);
  });

  it('retorna lista vazia quando não há cenários', async () => {
    const result = await useCase.execute();
    expect(result).toEqual([]);
  });

  it('retorna cenários ativos com hasOverride false quando não há mensagens', async () => {
    const scenario = EmailScenario.reconstitute({
      id: 'auth.password.reset',
      label: 'Redefinição de senha',
      section: 'security',
      applicableProfiles: ['customer-admin'],
      paused: false,
      isCustom: false,
      deletedAt: null,
    });
    await scenarioRepo.save(scenario);

    const result = await useCase.execute();

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'auth.password.reset',
      label: 'Redefinição de senha',
      section: 'security',
      applicableProfiles: ['customer-admin'],
      paused: false,
      isCustom: false,
      hasOverride: false,
    });
  });

  it('retorna hasOverride true quando há mensagem de override', async () => {
    const scenario = EmailScenario.reconstitute({
      id: 'auth.password.reset',
      label: 'Redefinição de senha',
      section: 'security',
      applicableProfiles: ['customer-admin'],
      paused: false,
      isCustom: false,
      deletedAt: null,
    });
    await scenarioRepo.save(scenario);

    const message = EmailMessage.create({
      scenarioId: 'auth.password.reset',
      locale: 'pt-BR',
      subject: 'Custom subject',
      bodyHtml: '<p>Custom body</p>',
      ctaLabel: 'Custom CTA',
    });
    await messageRepo.save(message);

    const result = await useCase.execute();

    expect(result[0]?.hasOverride).toBe(true);
  });

  it('não lista cenários com soft delete', async () => {
    const scenario = EmailScenario.reconstitute({
      id: 'auth.password.reset',
      label: 'Redefinição de senha',
      section: 'security',
      applicableProfiles: ['customer-admin'],
      paused: false,
      isCustom: false,
      deletedAt: new Date(),
    });
    await scenarioRepo.save(scenario);

    const result = await useCase.execute();
    expect(result).toHaveLength(0);
  });

  it('retorna múltiplos cenários com hasOverride correto para cada um', async () => {
    const s1 = EmailScenario.reconstitute({
      id: 'auth.password.reset',
      label: 'Reset',
      section: 'security',
      applicableProfiles: ['customer-admin'],
      paused: false,
      isCustom: false,
      deletedAt: null,
    });
    const s2 = EmailScenario.reconstitute({
      id: 'onboarding.invite.customer_admin',
      label: 'Invite',
      section: 'notifications',
      applicableProfiles: ['customer-admin'],
      paused: false,
      isCustom: false,
      deletedAt: null,
    });
    await scenarioRepo.save(s1);
    await scenarioRepo.save(s2);

    const msg = EmailMessage.create({
      scenarioId: 'auth.password.reset',
      locale: 'en',
      subject: 'S',
      bodyHtml: '<p>B</p>',
      ctaLabel: 'C',
    });
    await messageRepo.save(msg);

    const result = await useCase.execute();
    const reset = result.find((r) => r.id === 'auth.password.reset');
    const invite = result.find((r) => r.id === 'onboarding.invite.customer_admin');

    expect(reset?.hasOverride).toBe(true);
    expect(invite?.hasOverride).toBe(false);
  });
});
