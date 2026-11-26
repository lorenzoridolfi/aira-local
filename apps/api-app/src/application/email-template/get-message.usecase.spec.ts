import { EmailMessage, EmailScenario } from '../../domain/email-template';
import type { EmailMessageRepository, EmailScenarioRepository } from '../../domain/email-template';
import { LocaleInvalidError, ScenarioNotFoundError } from '../../domain/errors';
import { GetMessageUseCase } from './get-message.usecase';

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

describe('GetMessageUseCase', () => {
  let useCase: GetMessageUseCase;
  let scenarioRepo: InMemoryEmailScenarioRepository;
  let messageRepo: InMemoryEmailMessageRepository;

  const makeScenario = (id = 'auth.password.reset', deletedAt: Date | null = null) =>
    EmailScenario.reconstitute({
      id,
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
    useCase = new GetMessageUseCase(scenarioRepo, messageRepo);
  });

  it('retorna conteúdo default com isDefault true quando não há override', async () => {
    await scenarioRepo.save(makeScenario());

    const result = await useCase.execute({ scenarioId: 'auth.password.reset', locale: 'pt-BR' });

    expect(result.isDefault).toBe(true);
    expect(result.subject).toBe('Redefinição de senha');
    expect(result.scenarioId).toBe('auth.password.reset');
    expect(result.locale).toBe('pt-BR');
  });

  it('retorna conteúdo default em inglês', async () => {
    await scenarioRepo.save(makeScenario());

    const result = await useCase.execute({ scenarioId: 'auth.password.reset', locale: 'en' });

    expect(result.isDefault).toBe(true);
    expect(result.subject).toBe('Password Reset');
  });

  it('retorna override com isDefault false quando há mensagem personalizada', async () => {
    await scenarioRepo.save(makeScenario());

    const message = EmailMessage.create({
      scenarioId: 'auth.password.reset',
      locale: 'pt-BR',
      subject: 'Assunto customizado',
      bodyHtml: '<p>Corpo customizado</p>',
      ctaLabel: 'CTA customizado',
    });
    await messageRepo.save(message);

    const result = await useCase.execute({ scenarioId: 'auth.password.reset', locale: 'pt-BR' });

    expect(result.isDefault).toBe(false);
    expect(result.subject).toBe('Assunto customizado');
    expect(result.bodyHtml).toBe('<p>Corpo customizado</p>');
    expect(result.ctaLabel).toBe('CTA customizado');
  });

  // ── Slots da casca de e-mail (`greeting` / `title`) ────────────────────────
  // Não têm coluna em `email_messages`. Saem sempre do default, e é isso que
  // estes três testes travam — impedem que alguém "conserte" o use case lendo
  // os campos de um override que nunca vai tê-los.

  it('devolve greeting e title do cenário migrado para a casca', async () => {
    await scenarioRepo.save(makeScenario('onboarding.invite.accept'));

    const result = await useCase.execute({
      scenarioId: 'onboarding.invite.accept',
      locale: 'pt-BR',
    });

    expect(result.greeting).toBe('Olá,');
    expect(result.title).toBe('Você foi convidado para a {{nome_cliente}}');
  });

  it('greeting e title vêm do DEFAULT mesmo quando há override', async () => {
    await scenarioRepo.save(makeScenario('onboarding.invite.accept'));
    await messageRepo.save(
      EmailMessage.create({
        scenarioId: 'onboarding.invite.accept',
        locale: 'pt-BR',
        subject: 'Assunto customizado',
        bodyHtml: '<p>Corpo customizado</p>',
        ctaLabel: 'CTA customizado',
      }),
    );

    const result = await useCase.execute({
      scenarioId: 'onboarding.invite.accept',
      locale: 'pt-BR',
    });

    // O que o mjv-admin personaliza vem do override...
    expect(result.isDefault).toBe(false);
    expect(result.subject).toBe('Assunto customizado');
    // ...mas os slots da casca não, porque a tabela não os guarda.
    expect(result.greeting).toBe('Olá,');
    expect(result.title).toBe('Você foi convidado para a {{nome_cliente}}');
  });

  it('cenário ainda não migrado devolve string vazia, nunca undefined', async () => {
    // `auth.password.reset` não preenche os slots. Devolver `undefined` faria a
    // casca concatenar a string "undefined" dentro do HTML do e-mail.
    await scenarioRepo.save(makeScenario());

    const result = await useCase.execute({ scenarioId: 'auth.password.reset', locale: 'pt-BR' });

    expect(result.greeting).toBe('');
    expect(result.title).toBe('');
  });

  it('lança LocaleInvalidError para locale inválido', async () => {
    await scenarioRepo.save(makeScenario());

    await expect(
      useCase.execute({ scenarioId: 'auth.password.reset', locale: 'fr' }),
    ).rejects.toThrow(LocaleInvalidError);
  });

  it('lança ScenarioNotFoundError se cenário não existe', async () => {
    await expect(
      useCase.execute({ scenarioId: 'nao.existe', locale: 'pt-BR' }),
    ).rejects.toThrow(ScenarioNotFoundError);
  });

  it('lança ScenarioNotFoundError se cenário foi soft-deletado', async () => {
    await scenarioRepo.save(makeScenario('auth.password.reset', new Date()));

    await expect(
      useCase.execute({ scenarioId: 'auth.password.reset', locale: 'pt-BR' }),
    ).rejects.toThrow(ScenarioNotFoundError);
  });

  it('lança ScenarioNotFoundError quando cenário existe mas não tem default para o locale', async () => {
    // cenário sem defaults — cenário custom sem default
    const customScenario = EmailScenario.reconstitute({
      id: 'custom.sem.default',
      label: 'Custom sem default',
      section: 'notifications',
      applicableProfiles: ['customer-admin'],
      paused: false,
      isCustom: true,
      deletedAt: null,
    });
    await scenarioRepo.save(customScenario);

    await expect(
      useCase.execute({ scenarioId: 'custom.sem.default', locale: 'pt-BR' }),
    ).rejects.toThrow(ScenarioNotFoundError);
  });

  it('valida locale antes de buscar cenário — lança LocaleInvalidError', async () => {
    // sem cenário no repo; deve lançar LocaleInvalidError e não ScenarioNotFoundError
    await expect(
      useCase.execute({ scenarioId: 'qualquer', locale: 'zh' }),
    ).rejects.toThrow(LocaleInvalidError);
  });
});
