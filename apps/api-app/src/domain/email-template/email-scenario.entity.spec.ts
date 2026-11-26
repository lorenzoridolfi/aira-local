import { EmailScenario } from './email-scenario.entity';
import { ScenarioIdInvalidError, ValidationError } from '../errors';

const validInput = {
  id: 'auth.password.reset',
  label: 'Redefinição de senha',
  section: 'security' as const,
  applicableProfiles: ['customer-admin' as const],
};

describe('EmailScenario.create', () => {
  it('cria cenário com paused false, isCustom true e deletedAt null', () => {
    const scenario = EmailScenario.create(validInput);

    expect(scenario.id).toBe('auth.password.reset');
    expect(scenario.label).toBe('Redefinição de senha');
    expect(scenario.section).toBe('security');
    expect(scenario.applicableProfiles).toEqual(['customer-admin']);
    expect(scenario.paused).toBe(false);
    expect(scenario.isCustom).toBe(true);
    expect(scenario.deletedAt).toBeNull();
  });

  it('aceita ID com pontos, hífens e underscores', () => {
    expect(() =>
      EmailScenario.create({ ...validInput, id: 'auth.password_reset-v2' }),
    ).not.toThrow();
  });

  it('lança ScenarioIdInvalidError para ID com espaços', () => {
    expect(() =>
      EmailScenario.create({ ...validInput, id: 'id invalido' }),
    ).toThrow(ScenarioIdInvalidError);
  });

  it('lança ScenarioIdInvalidError para ID com letras maiúsculas', () => {
    expect(() =>
      EmailScenario.create({ ...validInput, id: 'Auth.Password' }),
    ).toThrow(ScenarioIdInvalidError);
  });

  it('lança ScenarioIdInvalidError para ID com caracteres especiais inválidos', () => {
    expect(() =>
      EmailScenario.create({ ...validInput, id: 'id!invalido' }),
    ).toThrow(ScenarioIdInvalidError);
  });

  it('lança ScenarioIdInvalidError para ID com mais de 32 caracteres', () => {
    expect(() =>
      EmailScenario.create({ ...validInput, id: 'a'.repeat(33) }),
    ).toThrow(ScenarioIdInvalidError);
  });

  it('aceita ID com exatamente 32 caracteres', () => {
    expect(() =>
      EmailScenario.create({ ...validInput, id: 'a'.repeat(32) }),
    ).not.toThrow();
  });

  it('lança ValidationError para section inválida', () => {
    expect(() =>
      // @ts-expect-error testando valor inválido
      EmailScenario.create({ ...validInput, section: 'invalid' }),
    ).toThrow(ValidationError);
  });

  it('lança ValidationError para applicableProfiles vazio', () => {
    expect(() =>
      EmailScenario.create({ ...validInput, applicableProfiles: [] }),
    ).toThrow(ValidationError);
  });

  it('aceita todos os sections válidos', () => {
    for (const section of ['notifications', 'security', 'billing', 'template'] as const) {
      expect(() => EmailScenario.create({ ...validInput, section })).not.toThrow();
    }
  });

  it('isola o array de applicableProfiles (imutabilidade)', () => {
    const profiles: ['customer-admin'] = ['customer-admin'];
    const scenario = EmailScenario.create({ ...validInput, applicableProfiles: profiles });
    profiles.push('customer-member' as never);
    expect(scenario.applicableProfiles).toHaveLength(1);
  });
});

describe('EmailScenario.reconstitute', () => {
  it('reconstitui sem validações preservando todos os campos', () => {
    const deletedAt = new Date('2024-01-01');
    const scenario = EmailScenario.reconstitute({
      id: 'any.id!',
      label: 'Label',
      section: 'security',
      applicableProfiles: ['mjv-admin'],
      paused: true,
      isCustom: false,
      deletedAt,
    });

    expect(scenario.id).toBe('any.id!');
    expect(scenario.paused).toBe(true);
    expect(scenario.isCustom).toBe(false);
    expect(scenario.deletedAt).toBe(deletedAt);
  });
});

describe('EmailScenario mutations', () => {
  it('pause() muda paused para true', () => {
    const scenario = EmailScenario.reconstitute({ ...validInput, paused: false, isCustom: false, deletedAt: null });
    scenario.pause();
    expect(scenario.paused).toBe(true);
  });

  it('resume() muda paused para false', () => {
    const scenario = EmailScenario.reconstitute({ ...validInput, paused: true, isCustom: false, deletedAt: null });
    scenario.resume();
    expect(scenario.paused).toBe(false);
  });

  it('softDelete() define deletedAt como Date', () => {
    const scenario = EmailScenario.reconstitute({ ...validInput, paused: false, isCustom: false, deletedAt: null });
    const before = new Date();
    scenario.softDelete();
    const after = new Date();

    expect(scenario.deletedAt).toBeInstanceOf(Date);
    expect(scenario.deletedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(scenario.deletedAt!.getTime()).toBeLessThanOrEqual(after.getTime());
  });
});

describe('EmailScenario.toProps', () => {
  it('retorna cópia dos props (modificar o resultado não afeta a entidade)', () => {
    const scenario = EmailScenario.create(validInput);
    const props = scenario.toProps();
    props.paused = true;
    props.applicableProfiles.push('mjv-admin');

    expect(scenario.paused).toBe(false);
    expect(scenario.applicableProfiles).toHaveLength(1);
  });
});
