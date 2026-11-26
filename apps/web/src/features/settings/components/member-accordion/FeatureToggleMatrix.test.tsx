import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FeatureToggleMatrix } from './FeatureToggleMatrix';
import type { FeatureFlag, TenantToolsEnabled } from '@/features/tenants/types';

// Incremento 3 (FF-17..FF-20) e `ferramentas-so-no-tenant`: a flag global do
// tenant não é teto nem cascateia. O toggle individual de cada member deve
// funcionar independente do estado global.

const member = { id: 'm1' };

// Personas DESLIGADA no nível do cliente. No modelo de override, isso NÃO
// pode travar nem zerar o toggle individual.
const personasOff: TenantToolsEnabled = {
  personas_sinteticas: false,
  workspaces: true,
  ai_squad: true,
};

const allOn: TenantToolsEnabled = {
  personas_sinteticas: true,
  workspaces: true,
  ai_squad: true,
};

// O CardItemToggle renderiza um <label data-slot="card-item-toggle"> e só
// monta o <Switch> (role="switch") quando NÃO está disabled. data-disabled
// fica "true" quando disabled. Localizamos o card pelo título visível.
const cardByTitle = (title: string): HTMLElement => {
  const el = Array.from(
    document.querySelectorAll<HTMLElement>('[data-slot="card-item-toggle"]'),
  ).find((c) => c.textContent?.includes(title));
  if (!el) throw new Error(`card "${title}" não encontrado`);
  return el;
};

const switchOf = (title: string): HTMLElement | null =>
  cardByTitle(title).querySelector<HTMLElement>('[role="switch"]');

describe('FeatureToggleMatrix — override individual (Inc. 3)', () => {
  it('FF-17: tool global OFF não desabilita o toggle individual', () => {
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={null}
        toolsEnabled={personasOff}
        onFeatureFlagChange={vi.fn()}
      />,
    );
    const card = cardByTitle('Personas');
    expect(card.getAttribute('data-disabled')).toBeNull();
    expect(switchOf('Personas')).not.toBeNull();
  });

  it('FF-18: checked reflete a flag individual (true) mesmo com a tool global OFF', () => {
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={[{ name: 'personas_sinteticas', enable: true }]}
        toolsEnabled={personasOff}
        onFeatureFlagChange={vi.fn()}
      />,
    );
    expect(switchOf('Personas')?.getAttribute('aria-checked')).toBe('true');
  });

  it('FF-18: desabilitar um membro específico (individual false) com a tool global ON', () => {
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={[{ name: 'personas_sinteticas', enable: false }]}
        toolsEnabled={allOn}
        onFeatureFlagChange={vi.fn()}
      />,
    );
    const sw = switchOf('Personas');
    expect(sw).not.toBeNull();
    expect(sw?.getAttribute('aria-checked')).toBe('false');
  });

  it('FF-17: clicar no toggle com a tool global OFF persiste a habilitação do membro', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={[{ name: 'personas_sinteticas', enable: false }]}
        toolsEnabled={personasOff}
        onFeatureFlagChange={onChange}
      />,
    );

    await user.click(switchOf('Personas')!);

    expect(onChange).toHaveBeenCalledTimes(1);
    const flags = onChange.mock.calls[0][0] as FeatureFlag[];
    expect(flags.find((f) => f.name === 'personas_sinteticas')?.enable).toBe(true);
  });

  it('grava a flag com a chave da tool, que é o que o useCanUseFeature lê', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={null}
        toolsEnabled={allOn}
        onFeatureFlagChange={onChange}
      />,
    );

    await user.click(switchOf('Personas')!);

    expect(onChange).toHaveBeenCalledWith([{ name: 'personas_sinteticas', enable: false }]);
  });

  it('troca só a flag tocada e preserva as demais, inclusive as que não são tool', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={[
          { name: 'workspaces', enable: true },
          { name: 'demo_febraban', enable: true },
          { name: 'personas_sinteticas', enable: true },
        ]}
        toolsEnabled={allOn}
        onFeatureFlagChange={onChange}
      />,
    );

    await user.click(switchOf('Personas')!);

    expect(onChange).toHaveBeenCalledWith([
      { name: 'workspaces', enable: true },
      { name: 'demo_febraban', enable: true },
      { name: 'personas_sinteticas', enable: false },
    ]);
  });

  it('mostra as quatro tools e a Quali, e nada de Flint Insights ou Radar Trends', () => {
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={[{ name: 'ai_squad', enable: false }]}
        toolsEnabled={allOn}
        onFeatureFlagChange={vi.fn()}
      />,
    );
    const titles = Array.from(
      document.querySelectorAll<HTMLElement>('[data-slot="card-item-toggle"]'),
    ).map((c) => c.textContent);
    // A Quali vem logo depois de Personas, como no painel do cliente.
    expect(titles).toEqual(['Personas', 'Pesquisa Quali', 'Espaços', 'AI Squads']);
    expect(switchOf('Espaços')?.getAttribute('aria-checked')).toBe('true');
    expect(switchOf('AI Squads')?.getAttribute('aria-checked')).toBe('false');
  });

  // Compatibilidade com o que já está no banco: até o backfill, a revogação do
  // membro está gravada com o RÓTULO da tool. Ela tem de seguir valendo, senão
  // o deploy devolve acesso a quem teve Personas revogada.
  it('honra o nome legado: "Personas" com enable false aparece desligada', () => {
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={[{ name: 'Personas', enable: false }]}
        toolsEnabled={allOn}
        onFeatureFlagChange={vi.fn()}
      />,
    );
    expect(switchOf('Personas')?.getAttribute('aria-checked')).toBe('false');
  });

  it('a chave da tool vence o nome legado quando as duas estão gravadas', () => {
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={[
          { name: 'Personas', enable: false },
          { name: 'personas_sinteticas', enable: true },
        ]}
        toolsEnabled={allOn}
        onFeatureFlagChange={vi.fn()}
      />,
    );
    expect(switchOf('Personas')?.getAttribute('aria-checked')).toBe('true');
  });

  // Espaços e AI Squads nasceram com a chave da tool: não têm nome legado.
  it('tool sem nome legado e ausente do array vale ligada', () => {
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={[{ name: 'demo_febraban', enable: true }]}
        toolsEnabled={allOn}
        onFeatureFlagChange={vi.fn()}
      />,
    );
    expect(switchOf('Espaços')?.getAttribute('aria-checked')).toBe('true');
    expect(switchOf('AI Squads')?.getAttribute('aria-checked')).toBe('true');
  });

  // Desligar pelo rótulo grava a CHAVE, sem tocar na entrada legada: quem
  // remove a duplicata é a cascata do api-app, não a matriz.
  it('ao desligar uma tool gravada só com o nome legado, grava a chave nova', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={[{ name: 'Personas', enable: true }]}
        toolsEnabled={allOn}
        onFeatureFlagChange={onChange}
      />,
    );

    await user.click(switchOf('Personas')!);

    expect(onChange).toHaveBeenCalledWith([
      { name: 'Personas', enable: true },
      { name: 'personas_sinteticas', enable: false },
    ]);
  });

  it('regressão: viewerContext "mjv" mantém checked + disabled (sem switch interativo)', () => {
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={[{ name: 'personas_sinteticas', enable: false }]}
        toolsEnabled={personasOff}
        viewerContext="mjv"
        onFeatureFlagChange={vi.fn()}
      />,
    );
    const card = cardByTitle('Personas');
    expect(card.getAttribute('data-disabled')).toBe('true');
    expect(switchOf('Personas')).toBeNull();
  });

  it('regressão: sem onFeatureFlagChange os toggles ficam disabled', () => {
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={null}
        toolsEnabled={allOn}
      />,
    );
    const card = cardByTitle('Personas');
    expect(card.getAttribute('data-disabled')).toBe('true');
    expect(switchOf('Personas')).toBeNull();
  });
});

// A Quali tem override individual como as tools (25/09). Nas flags do usuário
// `pesquisa_quali` é a Quali, e não mais nome antigo de Personas.
describe('FeatureToggleMatrix — Pesquisa Quali', () => {
  it('desligar a Quali grava pesquisa_quali false e preserva as demais', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={[{ name: 'personas_sinteticas', enable: true }]}
        onFeatureFlagChange={onChange}
      />,
    );

    await user.click(switchOf('Pesquisa Quali')!);

    expect(onChange).toHaveBeenCalledWith([
      { name: 'personas_sinteticas', enable: true },
      { name: 'pesquisa_quali', enable: false },
    ]);
  });

  it('pesquisa_quali ligada não religa Personas desligada', () => {
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={[
          { name: 'personas_sinteticas', enable: false },
          { name: 'pesquisa_quali', enable: true },
        ]}
        onFeatureFlagChange={vi.fn()}
      />,
    );

    expect(switchOf('Personas')?.getAttribute('aria-checked')).toBe('false');
    expect(switchOf('Pesquisa Quali')?.getAttribute('aria-checked')).toBe('true');
  });
});

// Spec `ferramentas-so-no-tenant` (D-2): o plano não tem ferramentas nem é
// teto. A matriz lista todas; a flag individual decide o estado de cada uma.
describe('FeatureToggleMatrix — sem recorte do plano', () => {
  const titulos = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-slot="card-item-toggle"]')).map(
      (c) => c.textContent ?? '',
    );

  it('a matriz lista as três tools', () => {
    render(<FeatureToggleMatrix member={member} featureFlags={null} onFeatureFlagChange={vi.fn()} />);

    // As três tools e a Quali, recurso de Personas.
    expect(titulos()).toHaveLength(4);
    expect(cardByTitle('Personas')).toBeTruthy();
    expect(cardByTitle('Pesquisa Quali')).toBeTruthy();
    expect(cardByTitle('Espaços')).toBeTruthy();
    expect(cardByTitle('AI Squads')).toBeTruthy();
  });

  // Com a flag individual OFF a tool continua na tela, desligada: nada filtra.
  it('tool com a flag individual OFF continua na tela, desligada', () => {
    render(
      <FeatureToggleMatrix
        member={member}
        featureFlags={[{ name: 'ai_squad', enable: false }]}
        onFeatureFlagChange={vi.fn()}
      />,
    );

    expect(titulos()).toHaveLength(4);
    expect(switchOf('AI Squads')?.getAttribute('aria-checked')).toBe('false');
  });
});
