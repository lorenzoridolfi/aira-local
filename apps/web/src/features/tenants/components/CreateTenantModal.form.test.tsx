import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { CreateTenantModal } from './CreateTenantModal';
import type { Tenant } from '../types';
import type { BillingSettings, Plan } from '@/features/settings/lib/plans-services-storage';

/**
 * ARQUIVO NOVO AO LADO de `CreateTenantModal.test.tsx`.
 *
 * O vizinho amarra `usePlans` a `DEFAULT_PLANS` + `DEFAULT_BILLING_SETTINGS`
 * via `importActual`, o que é ótimo para o caminho padrão mas torna
 * inalcançáveis de lá os ramos de catálogo vazio e de trial desabilitado — os
 * dois casos em que `resolvePlanSelection` desvia. Este arquivo mocka o mesmo
 * hook por um holder mutável e cobre o resto sem tocar nos 4 testes que já
 * passavam.
 */
const holder = vi.hoisted(() => ({
  plans: [] as Plan[],
  billing: undefined as BillingSettings | undefined,
  ensureLoaded: vi.fn(),
}));

vi.mock('@/features/settings/hooks/use-plans', () => ({ usePlans: () => holder }));

const PLANOS: Plan[] = [
  {
    id: 'p', title: 'P', assentos: 1, tokens: 10, storage: 50,
    monthlyPrice: 49.9, yearlyPrice: 499, active: true,
  },
  {
    id: 'm', title: 'M', assentos: 20, tokens: 100, storage: 500,
    monthlyPrice: 149.9, yearlyPrice: 1499, active: true,
  },
];

const BILLING: BillingSettings = { trialEnabled: true, trialDays: 14, trialPlanId: 'p' };

function setup(opts: { billing?: BillingSettings; plans?: Plan[] } = {}) {
  holder.plans = opts.plans ?? PLANOS;
  holder.billing = 'billing' in opts ? opts.billing : BILLING;
  holder.ensureLoaded = vi.fn();
  const onCreate = vi.fn(async (): Promise<Tenant> => ({
    id: 't', name: 'Acme', slug: 'acme', status: 'ativo', plan_id: 'p',
    member_count: 1, workspace_count: 0, seats_limit: 10,
    created_at: '2026-01-01T00:00:00.000Z',
  }));
  const onOpenChange = vi.fn();
  const view = render(
    <CreateTenantModal open onOpenChange={onOpenChange} onCreate={onCreate} />,
  );
  return { onCreate, onOpenChange, view };
}

const nome = () => screen.getByRole('textbox', { name: /^Nome$/i });
const url = () => screen.getByRole('textbox', { name: /^URL$/i });
const adminNome = () => screen.getByRole('textbox', { name: /Nome do admin/i });
const adminEmail = () => screen.getByRole('textbox', { name: /Email do admin/i });
const adicionar = () => screen.getByRole('button', { name: /Adicionar cliente|Criando/i });
const preencherValidos = () => {
  fireEvent.change(nome(), { target: { value: 'Acme' } });
  fireEvent.change(adminNome(), { target: { value: 'Bruno' } });
  fireEvent.change(adminEmail(), { target: { value: 'bruno@acme.com' } });
};

describe('CreateTenantModal — slug derivado do nome', () => {
  it('gera a URL a partir do nome, sem acento e sem caractere especial', () => {
    setup();
    fireEvent.change(nome(), { target: { value: 'Ação & Cia. Ltda' } });
    expect(url()).toHaveValue('acao-cia-ltda');
  });

  it('não deixa hífen sobrando nas pontas', () => {
    setup();
    fireEvent.change(nome(), { target: { value: '  ...Itaú!!!  ' } });
    expect(url()).toHaveValue('itau');
  });

  it('editar a URL na mão desliga o espelhamento do nome', () => {
    setup();
    fireEvent.change(nome(), { target: { value: 'Acme' } });
    expect(url()).toHaveValue('acme');
    fireEvent.change(url(), { target: { value: 'acme-brasil' } });
    fireEvent.change(nome(), { target: { value: 'Acme Corporation' } });
    expect(url()).toHaveValue('acme-brasil');
  });

  it('URL vazia bloqueia o envio mesmo com o resto preenchido', () => {
    setup();
    preencherValidos();
    fireEvent.change(url(), { target: { value: '' } });
    expect(adicionar()).toBeDisabled();
  });
});

describe('CreateTenantModal — seleção de plano', () => {
  it('com trial disponível, ele é a seleção inicial', () => {
    setup();
    expect(screen.getByRole('combobox', { name: /Plano/i })).toHaveTextContent(/Trial/);
  });

  it('sem trial habilitado, cai no primeiro plano ativo', () => {
    setup({ billing: { ...BILLING, trialEnabled: false } });
    const trigger = screen.getByRole('combobox', { name: /Plano/i });
    expect(trigger).toHaveTextContent(/P/);
    expect(trigger).not.toHaveTextContent(/Trial/);
  });

  it('trial apontando para um plano inexistente não conta como disponível', () => {
    setup({ billing: { ...BILLING, trialPlanId: 'g' } });
    expect(screen.getByRole('combobox', { name: /Plano/i })).not.toHaveTextContent(/Trial/);
  });

  it('sem billing nenhum, o trial não é oferecido', () => {
    setup({ billing: undefined });
    expect(screen.getByRole('combobox', { name: /Plano/i })).not.toHaveTextContent(/Trial/);
  });

  it('catálogo vazio desabilita o select e bloqueia o envio', () => {
    setup({ plans: [] });
    expect(screen.getByRole('combobox', { name: /Plano/i })).toBeDisabled();
    preencherValidos();
    expect(adicionar()).toBeDisabled();
  });

  it('carrega o catálogo sob demanda ao abrir', () => {
    setup();
    expect(holder.ensureLoaded).toHaveBeenCalled();
  });
});

describe('CreateTenantModal — validações', () => {
  it('CNPJ com dígitos a menos avisa e bloqueia; vazio ou completo liberam', async () => {
    const user = userEvent.setup();
    setup();
    preencherValidos();
    await user.click(screen.getByRole('button', { name: /Identidade/i }));
    const cnpj = screen.getByLabelText(/CNPJ/i);

    fireEvent.change(cnpj, { target: { value: '123' } });
    expect(screen.getByText(/CNPJ deve ter 14 dígitos/i)).toBeInTheDocument();
    expect(adicionar()).toBeDisabled();

    fireEvent.change(cnpj, { target: { value: '' } });
    expect(adicionar()).toBeEnabled();

    fireEvent.change(cnpj, { target: { value: '12345678000190' } });
    expect(screen.queryByText(/CNPJ deve ter 14 dígitos/i)).not.toBeInTheDocument();
    expect(adicionar()).toBeEnabled();
  });

  it('com envio de convite ligado, admin sem nome ou com email inválido bloqueia', () => {
    setup();
    fireEvent.change(nome(), { target: { value: 'Acme' } });
    fireEvent.change(adminEmail(), { target: { value: 'bruno@acme.com' } });
    expect(adicionar()).toBeDisabled(); // falta o nome do admin

    fireEvent.change(adminNome(), { target: { value: 'Bruno' } });
    fireEvent.change(adminEmail(), { target: { value: 'bruno@acme' } });
    expect(adicionar()).toBeDisabled(); // email sem domínio completo

    fireEvent.change(adminEmail(), { target: { value: 'bruno@acme.com' } });
    expect(adicionar()).toBeEnabled();
  });

  it('com o convite desligado, os campos do admin deixam de ser obrigatórios', async () => {
    const user = userEvent.setup();
    setup();
    fireEvent.change(nome(), { target: { value: 'Acme' } });
    expect(adicionar()).toBeDisabled();
    await user.click(screen.getByRole('switch'));
    expect(adicionar()).toBeEnabled();
  });

  it('período determinado exige data de fim não anterior ao início', async () => {
    const user = userEvent.setup();
    setup();
    preencherValidos();
    expect(adicionar()).toBeEnabled();
    await user.click(screen.getByRole('checkbox'));
    // Sem data de fim, o período deixa de ser válido.
    expect(adicionar()).toBeDisabled();
    await user.click(screen.getByRole('checkbox'));
    expect(adicionar()).toBeEnabled();
  });
});

describe('CreateTenantModal — seções opcionais e envio', () => {
  it('as três seções nascem colapsadas e abrem uma a uma', async () => {
    const user = userEvent.setup();
    setup();
    expect(screen.queryByLabelText(/Razão social/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Identidade/i }));
    expect(screen.getByLabelText(/Razão social/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Contato/i }));
    expect(screen.getByLabelText(/Email institucional/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Endereço/i }));
    expect(screen.getByLabelText(/Logradouro/i)).toBeInTheDocument();
  });

  it('"Preencher dados de teste" preenche e DESLIGA o envio de convite', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: /Preencher dados de teste/i }));
    expect(nome()).toHaveValue('Empresa Homolog');
    expect(url()).toHaveValue('empresa-homolog');
    expect(adminNome()).toHaveValue('Admin Teste');
    expect(screen.getByRole('switch')).not.toBeChecked();
    expect(adicionar()).toBeEnabled();
  });

  it('sem endereço preenchido, o payload vai com address undefined', async () => {
    const user = userEvent.setup();
    const { onCreate, onOpenChange } = setup();
    preencherValidos();
    await user.click(adicionar());
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Acme', slug: 'acme', address: undefined,
      legal_name: undefined, cnpj: undefined, is_trial: true,
    }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('endereço parcial é trimado e vai no payload', async () => {
    const user = userEvent.setup();
    const { onCreate } = setup();
    preencherValidos();
    await user.click(screen.getByRole('button', { name: /Endereço/i }));
    fireEvent.change(screen.getByLabelText(/Cidade/i), { target: { value: '  Recife  ' } });
    await user.click(adicionar());
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({
      address: expect.objectContaining({ city: 'Recife', street: undefined }),
    }));
  });

  it('endereço só com espaços NÃO conta como endereço', async () => {
    const user = userEvent.setup();
    const { onCreate } = setup();
    preencherValidos();
    await user.click(screen.getByRole('button', { name: /Endereço/i }));
    fireEvent.change(screen.getByLabelText(/Cidade/i), { target: { value: '   ' } });
    await user.click(adicionar());
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ address: undefined }));
  });

  it('sem trial, o payload sai com is_trial falso e os assentos do plano', async () => {
    const user = userEvent.setup();
    const { onCreate } = setup({ billing: { ...BILLING, trialEnabled: false } });
    preencherValidos();
    await user.click(adicionar());
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({
      is_trial: false, plan_id: 'p', seats_limit: 1,
    }));
  });

  it('campos de identidade e contato entram no payload já trimados', async () => {
    const user = userEvent.setup();
    const { onCreate } = setup();
    preencherValidos();
    await user.click(screen.getByRole('button', { name: /Identidade/i }));
    fireEvent.change(screen.getByLabelText(/Razão social/i), { target: { value: '  Acme S.A.  ' } });
    await user.click(screen.getByRole('button', { name: /Contato/i }));
    fireEvent.change(screen.getByLabelText(/Website/i), { target: { value: ' https://acme.com ' } });
    await user.click(adicionar());
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({
      legal_name: 'Acme S.A.', website: 'https://acme.com', trade_name: undefined,
    }));
  });

  it('o botão trava enquanto o onCreate não resolve', async () => {
    const user = userEvent.setup();
    holder.plans = PLANOS;
    holder.billing = BILLING;
    holder.ensureLoaded = vi.fn();
    let resolver: (() => void) | undefined;
    const onCreate = vi.fn(() => new Promise((res) => { resolver = () => res(undefined); }));
    render(
      <CreateTenantModal
        open
        onOpenChange={vi.fn()}
        onCreate={onCreate as unknown as React.ComponentProps<typeof CreateTenantModal>['onCreate']}
      />,
    );
    preencherValidos();
    await user.click(adicionar());
    await waitFor(() => expect(adicionar()).toBeDisabled());
    resolver?.();
    await waitFor(() => expect(onCreate).toHaveBeenCalled());
  });

  it('fechar o modal limpa tudo para a próxima abertura', () => {
    holder.plans = PLANOS;
    holder.billing = BILLING;
    holder.ensureLoaded = vi.fn();
    const props = { onOpenChange: vi.fn(), onCreate: vi.fn() as never };
    const { rerender } = render(<CreateTenantModal open {...props} />);
    fireEvent.change(nome(), { target: { value: 'Acme' } });
    expect(url()).toHaveValue('acme');

    rerender(<CreateTenantModal open={false} {...props} />);
    rerender(<CreateTenantModal open {...props} />);

    expect(nome()).toHaveValue('');
    expect(url()).toHaveValue('');
    expect(screen.getByRole('switch')).toBeChecked();
  });
});
