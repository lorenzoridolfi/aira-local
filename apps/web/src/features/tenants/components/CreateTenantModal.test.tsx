import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { CreateTenantModal } from './CreateTenantModal';
import type { Tenant } from '../types';

// usePlans agora delega ao PlansProvider (GET /admin/plans via useAuth). No
// teste de unidade do modal, mockamos o hook com os planos/billing default
// pra isolar do provider + auth + fetch.
vi.mock('@/features/settings/hooks/use-plans', async () => {
  const actual = await vi.importActual<
    typeof import('@/features/settings/lib/plans-services-storage')
  >('@/features/settings/lib/plans-services-storage');
  return {
    usePlans: () => ({
      plans: actual.DEFAULT_PLANS,
      billing: actual.DEFAULT_BILLING_SETTINGS,
      ensureLoaded: vi.fn(),
    }),
  };
});

function setup() {
  const onCreate = vi.fn(async (): Promise<Tenant> => ({
    id: 't', name: 'Acme', slug: 'acme', status: 'ativo',
    plan_id: 'p',
    member_count: 1, workspace_count: 0, seats_limit: 10,
    created_at: new Date().toISOString(),
  }));
  const onOpenChange = vi.fn();
  render(<CreateTenantModal open={true} onOpenChange={onOpenChange} onCreate={onCreate} />);
  return { onCreate, onOpenChange };
}

describe('CreateTenantModal', () => {
  it('renderiza campos top-level, plano (radio) e toggle envio ligado por default', () => {
    setup();
    expect(screen.getByRole('textbox', { name: /^Nome$/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Assentos/i)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^URL$/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Nome do admin/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Email do admin/i })).toBeInTheDocument();
    // Plano é um Select (combobox); por default seleciona Trial (billing.trialEnabled).
    const planTrigger = screen.getByRole('combobox', { name: /Plano/i });
    expect(planTrigger).toBeInTheDocument();
    expect(planTrigger).toHaveTextContent(/Trial/i);
    // Único switch do modal: envio de email de boas-vindas, ligado por default.
    const toggle = screen.getByRole('switch');
    expect(toggle).toBeChecked();
  });

  it('accordions de Identidade/Contato/Endereço começam colapsados', () => {
    setup();
    expect(screen.queryByLabelText(/Razão social/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Email institucional/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/CEP/i)).not.toBeInTheDocument();
  });

  it('Adicionar cliente fica desabilitado até preencher os 4 campos top-level', async () => {
    const user = userEvent.setup();
    setup();
    const submit = screen.getByRole('button', { name: /Adicionar cliente/i });
    expect(submit).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: /^Nome$/i }), 'Acme');
    await user.type(screen.getByRole('textbox', { name: /Nome do admin/i }), 'Bruno');
    await user.type(screen.getByRole('textbox', { name: /Email do admin/i }), 'bruno@acme.com');
    expect(submit).toBeEnabled();
  });

  it('chama onCreate com payload completo (4 campos + plano + SEATS_DEFAULT)', async () => {
    const user = userEvent.setup();
    const { onCreate } = setup();
    await user.type(screen.getByRole('textbox', { name: /^Nome$/i }), 'Acme');
    await user.type(screen.getByRole('textbox', { name: /Nome do admin/i }), 'Bruno');
    await user.type(screen.getByRole('textbox', { name: /Email do admin/i }), 'bruno@acme.com');
    await user.click(screen.getByRole('button', { name: /Adicionar cliente/i }));
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Acme',
      // seats_limit vem do plano selecionado: trial → plano 'p' (1 assento).
      seats_limit: 1,
      first_admin_name: 'Bruno',
      first_admin_email: 'bruno@acme.com',
      send_welcome_email: true,
      // Default selection é Trial quando billing.trialEnabled (default config).
      is_trial: true,
      // Trial usa o trialPlanId das configs (default 'p').
      plan_id: 'p',
    }));
  });

  it('plano é opcional: com "Sem plano" o botão habilita e onCreate vai sem plano', async () => {
    const user = userEvent.setup();
    const { onCreate } = setup();
    await user.type(screen.getByRole('textbox', { name: /^Nome$/i }), 'Acme');
    await user.type(screen.getByRole('textbox', { name: /Nome do admin/i }), 'Bruno');
    await user.type(screen.getByRole('textbox', { name: /Email do admin/i }), 'bruno@acme.com');
    await user.click(screen.getByRole('combobox', { name: /Plano/i }));
    await user.click(await screen.findByRole('option', { name: /Sem plano/i }));
    expect(screen.getByRole('combobox', { name: /Plano/i })).toHaveTextContent(/Sem plano/i);
    const submit = screen.getByRole('button', { name: /Adicionar cliente/i });
    expect(submit).toBeEnabled();
    await user.click(submit);
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Acme',
      plan_id: undefined,
      is_trial: false,
    }));
  });
});
