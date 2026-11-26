import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { Tenant } from '../types';
import { OperationalCostChip, TenantSnapshotHeader } from './TenantSnapshotHeader';

function makeTenant(overrides: Partial<Tenant> = {}): Tenant {
  return {
    id: 'tenant-itau',
    name: 'Itaú',
    slug: 'itau',
    status: 'ativo',
    member_count: 12,
    workspace_count: 4,
    seats_limit: 20,
    created_at: '2026-01-15T10:00:00.000Z',
    ...overrides,
  } as Tenant;
}

// O valor de cada KPI vive num <span> irmão do label; o tom (default/warning/
// destructive) só é observável pela classe desse span — o hint fica num
// TooltipContent em portal, que o Radix só monta com o tooltip aberto.
function kpiValue(text: string): HTMLElement {
  return screen.getByText(text);
}

describe('TenantSnapshotHeader — KPIs a partir de overrideKpis', () => {
  it('usa os números do override e marca margem/health positivos como tom default', () => {
    render(
      <TenantSnapshotHeader
        tenant={makeTenant()}
        overrideKpis={{ mrrBrl: 45_000, aiCostBrl: 12_400, marginBrl: 32_600, healthScore: 92 }}
      />,
    );

    expect(screen.getByText('MRR')).toBeInTheDocument();
    expect(kpiValue('R$ 45.000')).toBeInTheDocument();
    expect(kpiValue('R$ 12.400')).toBeInTheDocument();
    expect(kpiValue('R$ 32.600')).toHaveClass('text-foreground');
    expect(kpiValue('92')).toHaveClass('text-foreground');
  });

  it('com MRR zero não divide por zero e marca margem negativa como destructive', async () => {
    const user = userEvent.setup();

    render(
      <TenantSnapshotHeader
        tenant={makeTenant()}
        overrideKpis={{ mrrBrl: 0, aiCostBrl: 500, marginBrl: -500, healthScore: 60 }}
      />,
    );

    expect(kpiValue('R$ 0')).toBeInTheDocument();
    expect(kpiValue('-R$ 500')).toHaveClass('text-destructive');
    // health 60 cai na faixa [50, 80) → warning
    expect(kpiValue('60')).toHaveClass('text-amber-600');

    // O hint da margem só aparece com o tooltip aberto; 0% prova o guarda de
    // divisão por zero (e não NaN%).
    // O Radix duplica o conteúdo do tooltip (visível + região aria-live), daí o findAll.
    await user.hover(kpiValue('-R$ 500'));
    expect(await screen.findAllByText('0% do MRR')).not.toHaveLength(0);
  });

  it('marca health abaixo de 50 como destructive', () => {
    render(
      <TenantSnapshotHeader
        tenant={makeTenant()}
        overrideKpis={{ mrrBrl: 1_200, aiCostBrl: 380, marginBrl: 820, healthScore: 28 }}
      />,
    );

    expect(kpiValue('28')).toHaveClass('text-destructive');
  });

  it('calcula o percentual da margem sobre o MRR no hint', async () => {
    const user = userEvent.setup();

    render(
      <TenantSnapshotHeader
        tenant={makeTenant()}
        overrideKpis={{ mrrBrl: 45_000, aiCostBrl: 12_400, marginBrl: 32_600, healthScore: 92 }}
      />,
    );

    await user.hover(kpiValue('R$ 32.600'));
    expect(await screen.findAllByText('72% do MRR')).not.toHaveLength(0);
  });
});

describe('TenantSnapshotHeader — KPIs a partir do mock de uso', () => {
  it('sem override, lê a linha de uso do tenant pelo id', () => {
    render(<TenantSnapshotHeader tenant={makeTenant({ id: 'tenant-itau' })} />);

    expect(kpiValue('R$ 45.000')).toBeInTheDocument();
    expect(kpiValue('R$ 12.400')).toBeInTheDocument();
    expect(kpiValue('R$ 32.600')).toHaveClass('text-foreground');
    expect(kpiValue('92')).toHaveClass('text-foreground');
  });

  it('aplica os tons de alerta quando o uso tem margem negativa e health médio', () => {
    render(<TenantSnapshotHeader tenant={makeTenant({ id: 'tenant-vibra' })} />);

    // tenant-vibra: mrr 0, margem -2.100, health 65
    expect(kpiValue('R$ 0')).toBeInTheDocument();
    expect(kpiValue('-R$ 2.100')).toHaveClass('text-destructive');
    expect(kpiValue('65')).toHaveClass('text-amber-600');
  });

  it('marca health baixo do uso como destructive', () => {
    render(<TenantSnapshotHeader tenant={makeTenant({ id: 'tenant-mundo-livre' })} />);

    expect(kpiValue('28')).toHaveClass('text-destructive');
  });

  it('cai em travessões quando não há linha de uso para o tenant', () => {
    render(<TenantSnapshotHeader tenant={makeTenant({ id: 'tenant-inexistente' })} />);

    expect(screen.getAllByText('—')).toHaveLength(4);
    expect(screen.getByText('MRR')).toBeInTheDocument();
    expect(screen.getByText('Custo IA')).toBeInTheDocument();
    expect(screen.getByText('Margem')).toBeInTheDocument();
    expect(screen.getByText('Health')).toBeInTheDocument();
  });
});

describe('TenantSnapshotHeader — banner de urgência', () => {
  it('não renderiza o banner quando não há nada urgente', () => {
    render(
      <TenantSnapshotHeader
        tenant={makeTenant()}
        overridePayment={{ status: 'ok', nextRenewalAt: '2026-05-15T00:00:00.000Z' }}
      />,
    );

    expect(screen.queryByText('Atenção')).not.toBeInTheDocument();
  });

  it.each(['overdue', 'card_declined'] as const)(
    'avisa fatura em atraso quando o pagamento override está %s',
    (status) => {
      render(
        <TenantSnapshotHeader
          tenant={makeTenant()}
          overridePayment={{ status, nextRenewalAt: null }}
        />,
      );

      expect(screen.getByText('Atenção')).toBeInTheDocument();
      expect(screen.getByText('fatura em atraso')).toBeInTheDocument();
    },
  );

  it.each(['ok', 'pending', 'trial'] as const)(
    'não avisa nada quando o pagamento override está %s',
    (status) => {
      render(
        <TenantSnapshotHeader
          tenant={makeTenant()}
          overridePayment={{ status, nextRenewalAt: null }}
        />,
      );

      expect(screen.queryByText('Atenção')).not.toBeInTheDocument();
    },
  );

  // Sem overridePayment o componente conta as faturas atrasadas do mock global
  // (MOCK_INVOICES) — que hoje tem exatamente uma, daí o rótulo no singular.
  it('sem override, conta as faturas atrasadas do mock e usa o rótulo singular', () => {
    render(<TenantSnapshotHeader tenant={makeTenant()} />);

    expect(screen.getByText('1 fatura em atraso')).toBeInTheDocument();
  });

  it('avisa pausa manual e concatena com a fatura em atraso', () => {
    render(
      <TenantSnapshotHeader
        tenant={makeTenant({ status: 'pausado', paused_reason: 'admin' })}
        overridePayment={{ status: 'overdue', nextRenewalAt: null }}
      />,
    );

    expect(screen.getByText('fatura em atraso · cliente pausado manualmente')).toBeInTheDocument();
  });

  it('não avisa pausa manual quando a pausa foi por inadimplência', () => {
    render(
      <TenantSnapshotHeader
        tenant={makeTenant({ status: 'pausado', paused_reason: 'inadimplencia' })}
        overridePayment={{ status: 'ok', nextRenewalAt: null }}
      />,
    );

    expect(screen.queryByText(/cliente pausado manualmente/)).not.toBeInTheDocument();
  });

  it('permite fechar o banner', async () => {
    const user = userEvent.setup();

    render(
      <TenantSnapshotHeader
        tenant={makeTenant()}
        overridePayment={{ status: 'overdue', nextRenewalAt: null }}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Fechar aviso' }));

    expect(screen.queryByText('fatura em atraso')).not.toBeInTheDocument();
  });
});

describe('OperationalCostChip', () => {
  it('mostra o custo de IA do tenant', () => {
    render(<OperationalCostChip tenant={makeTenant({ id: 'tenant-itau' })} />);

    expect(screen.getByText('Custo IA')).toBeInTheDocument();
    expect(screen.getByText('R$ 12.400')).toBeInTheDocument();
  });

  it('mostra travessão quando o tenant não tem linha de uso', () => {
    render(<OperationalCostChip tenant={makeTenant({ id: 'tenant-inexistente' })} />);

    expect(screen.getByText('—')).toBeInTheDocument();
  });
});
