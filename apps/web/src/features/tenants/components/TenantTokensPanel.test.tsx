import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect } from 'vitest';
import { TenantTokensPanel } from './TenantTokensPanel';
import type { Tenant } from '../types';

// `tenant-itau` é a única linha de MOCK_TENANTS_USAGE com breakdown; qualquer
// outro id exercita o caminho "sem uso registrado".
const ITAU_ID = 'tenant-itau';

function makeTenant(over: Partial<Tenant> = {}): Tenant {
  return {
    id: ITAU_ID, name: 'Itaú', slug: 'itau', status: 'ativo', plan_id: 'm',
    member_count: 12, workspace_count: 4, seats_limit: 20,
    created_at: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

const abrir = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: /Uso geral de tokens/i }));

describe('TenantTokensPanel — cabeçalho', () => {
  it('usa o consumo do mock quando o tenant tem uso registrado', () => {
    render(<TenantTokensPanel tenant={makeTenant()} />);
    // 4.540.000 / 8.000.000 = 56,75% → formatTokens abrevia em milhões.
    expect(screen.getByText(/4\.5M \/ 8\.0M · 57%/)).toBeInTheDocument();
  });

  it('tenant sem uso registrado mostra zero sem quebrar', () => {
    render(<TenantTokensPanel tenant={makeTenant({ id: 'tenant-inexistente' })} />);
    // limit = 0 → o percentual não pode virar NaN nem Infinity.
    expect(screen.getByText(/^0 \/ 0 · 0%$/)).toBeInTheDocument();
  });

  it('overrideData vence o mock', () => {
    render(
      <TenantTokensPanel
        tenant={makeTenant()}
        overrideData={{ consumed: 2_000, limit: 10_000 }}
      />,
    );
    expect(screen.getByText(/2k \/ 10k · 20%/)).toBeInTheDocument();
  });

  it('abrevia abaixo de mil sem sufixo', () => {
    render(
      <TenantTokensPanel tenant={makeTenant()} overrideData={{ consumed: 250, limit: 999 }} />,
    );
    expect(screen.getByText(/250 \/ 999 · 25%/)).toBeInTheDocument();
  });

  it('consumo acima do limite trava a barra em 100%', () => {
    render(
      <TenantTokensPanel tenant={makeTenant()} overrideData={{ consumed: 5_000, limit: 1_000 }} />,
    );
    expect(screen.getByText(/5k \/ 1k · 100%/)).toBeInTheDocument();
  });
});

describe('TenantTokensPanel — detalhamento por ferramenta', () => {
  it('sem breakdown, abrir o painel não mostra linha nenhuma', async () => {
    const user = userEvent.setup();
    render(
      <TenantTokensPanel
        tenant={makeTenant({ id: 'tenant-inexistente' })}
        overrideData={{ consumed: 100, limit: 1_000 }}
      />,
    );
    await abrir(user);
    expect(screen.queryByText('Chat')).not.toBeInTheDocument();
    expect(screen.queryByText('Personas sintéticas')).not.toBeInTheDocument();
  });

  it('com o breakdown do mock, lista Chat e as duas ferramentas', async () => {
    const user = userEvent.setup();
    render(<TenantTokensPanel tenant={makeTenant()} />);
    await abrir(user);
    expect(await screen.findByText('Chat')).toBeInTheDocument();
    expect(screen.getByText('Personas sintéticas')).toBeInTheDocument();
    expect(screen.getByText('Pesquisa Quali')).toBeInTheDocument();
  });

  it('o breakdown do overrideData é normalizado de camelCase para as chaves do domínio', async () => {
    const user = userEvent.setup();
    render(
      <TenantTokensPanel
        tenant={makeTenant()}
        overrideData={{
          consumed: 1_000, limit: 10_000,
          breakdown: {
            chat: 1_000, personasSinteticas: 2_000, pesquisaQuali: 3_000,
            airaInsights: 0, radarTrends: 0, aiSquad: 4_000,
          },
        }}
      />,
    );
    await abrir(user);
    // 1.000/10.000 = 10,0% no Chat; 2.000 = 20,0%; 3.000 = 30,0%.
    expect(await screen.findByText(/1k · 10\.0%/)).toBeInTheDocument();
    expect(screen.getByText(/2k · 20\.0%/)).toBeInTheDocument();
    expect(screen.getByText(/3k · 30\.0%/)).toBeInTheDocument();
    expect(screen.getByText('AI Squad')).toBeInTheDocument();
    expect(screen.getByText(/4k · 40\.0%/)).toBeInTheDocument();
  });

  it('limite zero com breakdown mantém todos os percentuais em zero', async () => {
    const user = userEvent.setup();
    render(
      <TenantTokensPanel
        tenant={makeTenant()}
        overrideData={{
          consumed: 0, limit: 0,
          breakdown: {
            chat: 500, personasSinteticas: 500, pesquisaQuali: 500,
            airaInsights: 0, radarTrends: 0, aiSquad: 500,
          },
        }}
      />,
    );
    await abrir(user);
    expect(await screen.findByText('Chat')).toBeInTheDocument();
    expect(screen.getAllByText(/· 0\.0%/).length).toBeGreaterThanOrEqual(3);
  });

  it('ferramenta desligada no tenant é renderizada esmaecida', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <TenantTokensPanel
        tenant={makeTenant({
          tools_enabled: {
            personas_sinteticas: false, workspaces: false, ai_squad: false,
          },
        })}
      />,
    );
    await abrir(user);
    await screen.findByText('Personas sintéticas');
    // A classe de esmaecimento só existe quando alguma ferramenta está off.
    expect(container.querySelector('.bg-muted-foreground\\/40, .bg-muted')).toBeTruthy();
  });

  it('sem tools_enabled no tenant, vale o default (todas ligadas)', async () => {
    const user = userEvent.setup();
    render(<TenantTokensPanel tenant={makeTenant({ tools_enabled: undefined })} />);
    await abrir(user);
    expect(await screen.findByText('Personas sintéticas')).toBeInTheDocument();
  });
});
