import { EmailMessage } from './email-message.entity';

const validInput = {
  scenarioId: 'auth.password.reset',
  locale: 'pt-BR' as const,
  subject: 'Redefinição de senha',
  bodyHtml: '<p>Clique no link abaixo.</p>',
  ctaLabel: 'Redefinir senha',
};

describe('EmailMessage.create', () => {
  it('cria mensagem com todos os campos e updatedAt gerado automaticamente', () => {
    const before = new Date();
    const message = EmailMessage.create(validInput);
    const after = new Date();

    expect(message.scenarioId).toBe('auth.password.reset');
    expect(message.locale).toBe('pt-BR');
    expect(message.subject).toBe('Redefinição de senha');
    expect(message.bodyHtml).toBe('<p>Clique no link abaixo.</p>');
    expect(message.ctaLabel).toBe('Redefinir senha');
    expect(message.updatedAt).toBeInstanceOf(Date);
    expect(message.updatedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(message.updatedAt.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  it('aceita os 3 locales válidos', () => {
    for (const locale of ['pt-BR', 'en', 'es'] as const) {
      expect(() => EmailMessage.create({ ...validInput, locale })).not.toThrow();
    }
  });
});

describe('EmailMessage.reconstitute', () => {
  it('reconstitui preservando updatedAt original', () => {
    const updatedAt = new Date('2024-06-15T10:00:00Z');
    const message = EmailMessage.reconstitute({ ...validInput, updatedAt });

    expect(message.updatedAt).toBe(updatedAt);
    expect(message.scenarioId).toBe('auth.password.reset');
  });
});

describe('EmailMessage.toProps', () => {
  it('retorna cópia dos props (modificar o resultado não afeta a entidade)', () => {
    const message = EmailMessage.create(validInput);
    const props = message.toProps();
    props.subject = 'Modificado';

    expect(message.subject).toBe('Redefinição de senha');
  });
});
