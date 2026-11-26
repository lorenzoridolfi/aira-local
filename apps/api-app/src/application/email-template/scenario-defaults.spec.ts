import { describe, it, expect } from 'vitest';
import { SCENARIO_DEFAULTS } from './scenario-defaults';

describe('SCENARIO_DEFAULTS - onboarding.invite.mjv_member', () => {
  it('deve ter o cenário mjv_member com locale pt-BR', () => {
    const scenario = SCENARIO_DEFAULTS['onboarding.invite.mjv_member'];
    expect(scenario).toBeDefined();
    expect(scenario['pt-BR']).toBeDefined();
    expect(scenario['pt-BR'].subject).toBeTruthy();
    expect(scenario['pt-BR'].bodyHtml).toContain('{{nome_convidado}}');
    expect(scenario['pt-BR'].bodyHtml).toContain('{{nome_cliente}}');
    expect(scenario['pt-BR'].bodyHtml).toContain('{{link_plataforma}}');
    expect(scenario['pt-BR'].bodyHtml).not.toContain('{{senha_temporaria}}');
    expect(scenario['pt-BR'].bodyHtml).not.toContain('{{link_redefinir_senha}}');
  });
});
