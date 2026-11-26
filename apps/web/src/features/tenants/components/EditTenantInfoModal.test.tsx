import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { EditTenantInfoModal } from './EditTenantInfoModal';
import type { Tenant } from '../types';
import type { BillingSettings, Plan } from '@/features/settings/lib/plans-services-storage';

// Mesmo recorte do CreateTenantModal.test.tsx: `usePlans` delega ao PlansProvider
// (GET /admin/plans via useAuth). No teste de unidade do modal, mockamos o hook
// para isolar de provider + auth + fetch. O `holder` existe porque a fábrica do
// vi.mock roda ANTES das consts do módulo — sem ele, cada teste não conseguiria
// trocar os planos.
const holder = vi.hoisted(() => ({
  plans: [] as Plan[],
  billing: undefined as BillingSettings | undefined,
  ensureLoaded: vi.fn(),
}));

vi.mock('@/features/settings/hooks/use-plans', () => ({
  usePlans: () => holder,
}));

const PLANOS: Plan[] = [
  {
    id: 'p', title: 'P', assentos: 1, tokens: 10, storage: 50,
    monthlyPrice: 49.9, yearlyPrice: 499, active: true,
  },
  {
    id: 'm', title: 'M', assentos: 20, tokens: 100, storage: 500,
    monthlyPrice: 149.9, yearlyPrice: 1499, active: true,
  },
  {
    id: 'g', title: 'G', assentos: 100, tokens: 500, storage: 1500,
    monthlyPrice: 499.9, yearlyPrice: 4999, active: false,
  },
];

const BILLING: BillingSettings = { trialEnabled: true, trialDays: 14, trialPlanId: 'p' };

function makeTenant(over: Partial<Tenant> = {}): Tenant {
  return {
    id: 't1', name: 'Acme', slug: 'acme', status: 'ativo', plan_id: 'm',
    member_count: 1, workspace_count: 2, seats_limit: 20,
    created_at: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

function setup(over: Partial<Tenant> = {}, opts: { billing?: BillingSettings; plans?: Plan[] } = {}) {
  holder.plans = opts.plans ?? PLANOS;
  holder.billing = 'billing' in opts ? opts.billing : BILLING;
  holder.ensureLoaded = vi.fn();
  const tenant = makeTenant(over);
  const onSave = vi.fn(async () => undefined);
  const onOpenChange = vi.fn();
  const view = render(
    <EditTenantInfoModal open onOpenChange={onOpenChange} tenant={tenant} onSave={onSave} />,
  );
  return { tenant, onSave, onOpenChange, view };
}

const salvar = () => screen.getByRole('button', { name: /^Salvar$/i });
const preencher = () => screen.getByRole('button', { name: /Preencher dados de teste/i });

describe('EditTenantInfoModal', () => {
  it('abre com o nome do tenant e as quatro seções colapsadas', () => {
    setup();
    expect(screen.getByText('Dados de Acme')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Nome$/i })).toHaveValue('Acme');
    // Colapsadas = conteúdo DESMONTADO, não escondido.
    expect(screen.queryByLabelText(/Razão social/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Email institucional/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/CEP/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Logradouro/i)).not.toBeInTheDocument();
  });

  it('carrega o catálogo de planos ao abrir', () => {
    setup();
    expect(holder.ensureLoaded).toHaveBeenCalled();
  });

  it('mostra o plano contratado do tenant com os assentos', () => {
    setup({ plan_id: 'm' });
    expect(screen.getByRole('combobox', { name: /Plano/i })).toHaveTextContent(/M/);
    expect(screen.getByRole('combobox', { name: /Plano/i })).toHaveTextContent(/20 assentos/);
  });

  it('tenant em trial abre com Trial selecionado e mostra os dias', () => {
    setup({ status: 'trial' });
    const trigger = screen.getByRole('combobox', { name: /Plano/i });
    expect(trigger).toHaveTextContent(/Trial/);
    expect(trigger).toHaveTextContent(/14 dias/);
  });

  it('sem trial habilitado, tenant em trial cai no plano contratado', () => {
    setup({ status: 'trial', plan_id: 'm' }, { billing: { ...BILLING, trialEnabled: false } });
    expect(screen.getByRole('combobox', { name: /Plano/i })).toHaveTextContent(/M/);
  });

  it('sem plano ativo nenhum, o select fica desabilitado e Salvar bloqueado', () => {
    setup({}, { plans: [] });
    expect(screen.getByRole('combobox', { name: /Plano/i })).toBeDisabled();
    expect(salvar()).toBeDisabled();
  });

  it('avisa e bloqueia quando o plano tem menos assentos do que já está em uso', () => {
    // plano 'p' tem 1 assento; o tenant já tem 5 membros.
    setup({ plan_id: 'p', member_count: 5 });
    expect(screen.getByText(/1 assentos < 5 em uso/i)).toBeInTheDocument();
    expect(salvar()).toBeDisabled();
  });

  it('nome vazio bloqueia Salvar', async () => {
    const user = userEvent.setup();
    setup();
    await user.clear(screen.getByRole('textbox', { name: /^Nome$/i }));
    expect(salvar()).toBeDisabled();
  });

  it('Preencher dados de teste abre as quatro seções e popula todos os campos', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(preencher());

    expect(screen.getByLabelText(/Razão social/i)).toHaveValue('Empresa Homolog S.A.');
    expect(screen.getByLabelText(/Nome fantasia/i)).toHaveValue('Homolog Corp');
    expect(screen.getByLabelText(/CNPJ/i)).toHaveValue('12.345.678/0001-90');
    expect(screen.getByLabelText(/Email institucional/i)).toHaveValue('contato@homolog.com.br');
    expect(screen.getByLabelText(/Telefone/i)).toHaveValue('(11) 99999-8888');
    expect(screen.getByLabelText(/Website/i)).toHaveValue('https://homolog.com.br');
    expect(screen.getByLabelText(/CEP/i)).toHaveValue('01310-100');
    expect(screen.getByLabelText(/Logradouro/i)).toHaveValue('Av. Paulista');
    expect(screen.getByLabelText(/Número/i)).toHaveValue('1000');
    expect(screen.getByLabelText(/Complemento/i)).toHaveValue('Sala 42');
    expect(screen.getByLabelText(/Bairro/i)).toHaveValue('Bela Vista');
    expect(screen.getByLabelText(/Cidade/i)).toHaveValue('São Paulo');
    // A seção do admin também abre.
    expect(screen.getByLabelText(/^Nome$/i, { selector: '#tenant-info-admin-name' })).toHaveValue(
      'Admin Teste',
    );
  });

  it('Identidade abre e fecha pelo próprio cabeçalho', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: /Identidade/i }));
    expect(screen.getByLabelText(/Razão social/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Identidade/i }));
    expect(screen.queryByLabelText(/Razão social/i)).not.toBeInTheDocument();
  });

  it('Contato, Endereço e Admin responsável abrem pelo cabeçalho', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: /Contato/i }));
    expect(screen.getByLabelText(/Email institucional/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Endereço/i }));
    expect(screen.getByLabelText(/CEP/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Admin responsável/i }));
    expect(screen.getByLabelText(/Email/i, { selector: '#tenant-info-admin-email' })).toBeInTheDocument();
  });

  it('CNPJ incompleto mostra o erro e bloqueia Salvar; completo libera', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: /Identidade/i }));
    const cnpj = screen.getByLabelText(/CNPJ/i);

    // ⚠️ `fireEvent.change` e não `user.type`: cada tecla re-renderiza o modal
    // INTEIRO (o Select de UF tem 27 itens, mais dois DatePickers), e digitar os
    // 14 dígitos levava o teste a 7,4 s — metade do `testTimeout` de 15 s do
    // `vitest.config.ts` em máquina livre, e bem mais sob carga. A máscara é
    // aplicada no onChange, então uma mudança única produz exatamente o mesmo
    // valor final que 14 teclas.
    fireEvent.change(cnpj, { target: { value: '123' } });
    expect(screen.getByText(/CNPJ deve ter 14 dígitos/i)).toBeInTheDocument();
    expect(salvar()).toBeDisabled();

    fireEvent.change(cnpj, { target: { value: '' } });
    // Vazio é válido — o campo é opcional.
    expect(screen.queryByText(/CNPJ deve ter 14 dígitos/i)).not.toBeInTheDocument();
    expect(salvar()).toBeEnabled();

    fireEvent.change(cnpj, { target: { value: '12345678000190' } });
    expect(screen.queryByText(/CNPJ deve ter 14 dígitos/i)).not.toBeInTheDocument();
    expect(salvar()).toBeEnabled();
  });

  it('desmarcar Indeterminado exige data de fim: sem ela, Salvar fica bloqueado', async () => {
    const user = userEvent.setup();
    setup();
    expect(salvar()).toBeEnabled();
    await user.click(screen.getByRole('checkbox'));
    // periodEnd continua vazio → periodValid falso.
    expect(salvar()).toBeDisabled();
    // Remarcar limpa o fim e volta a valer.
    await user.click(screen.getByRole('checkbox'));
    expect(salvar()).toBeEnabled();
  });

  it('salva o patch sem endereço quando nenhum campo de endereço foi preenchido', async () => {
    const user = userEvent.setup();
    const { onSave, onOpenChange } = setup({ plan_id: 'm', member_count: 3 });
    fireEvent.change(screen.getByRole('textbox', { name: /^Nome$/i }), {
      target: { value: '  Acme Editada  ' },
    });
    await user.click(salvar());

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      name: 'Acme Editada',
      seats_limit: 20,
      plan_id: 'm',
      status: 'ativo',
      legal_name: undefined,
      trade_name: undefined,
      cnpj: undefined,
      email: undefined,
      phone: undefined,
      website: undefined,
      address: undefined,
      firstAdminName: undefined,
      firstAdminEmail: undefined,
    });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('salva o endereço completo depois do preenchimento de teste', async () => {
    const user = userEvent.setup();
    const { onSave } = setup({ plan_id: 'm' });
    await user.click(preencher());
    await user.click(salvar());

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        legal_name: 'Empresa Homolog S.A.',
        trade_name: 'Homolog Corp',
        cnpj: '12.345.678/0001-90',
        email: 'contato@homolog.com.br',
        website: 'https://homolog.com.br',
        firstAdminName: 'Admin Teste',
        firstAdminEmail: 'admin@homolog.com.br',
        address: expect.objectContaining({
          cep: '01310-100',
          street: 'Av. Paulista',
          number: '1000',
          complement: 'Sala 42',
          district: 'Bela Vista',
          city: 'São Paulo',
          state: 'SP',
        }),
      }),
    );
  });

  it('tenant em trial salva status trial e preserva o plano contratado', async () => {
    const user = userEvent.setup();
    const { onSave } = setup({ status: 'trial', plan_id: 'm' });
    await user.click(salvar());
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'trial', plan_id: 'm', seats_limit: 1 }),
    );
  });

  it('trial sem plano contratado cai no primeiro plano ativo', async () => {
    const user = userEvent.setup();
    const { onSave } = setup({ status: 'trial', plan_id: undefined });
    await user.click(salvar());
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ plan_id: 'p' }));
  });

  it('tenant pausado NÃO tem o status alterado por este modal', async () => {
    const user = userEvent.setup();
    const { onSave } = setup({ status: 'pausado', plan_id: 'm' });
    await user.click(salvar());
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ status: 'pausado' }));
  });

  it('mostra "Salvando..." e mantém o botão travado enquanto o onSave não resolve', async () => {
    const user = userEvent.setup();
    holder.plans = PLANOS;
    holder.billing = BILLING;
    holder.ensureLoaded = vi.fn();
    let resolver: (() => void) | undefined;
    const onSave = vi.fn(() => new Promise<void>((res) => { resolver = () => res(); }));
    render(
      <EditTenantInfoModal
        open
        onOpenChange={vi.fn()}
        tenant={makeTenant({ plan_id: 'm' })}
        onSave={onSave}
      />,
    );
    await user.click(salvar());
    expect(await screen.findByRole('button', { name: /Salvando\.\.\./i })).toBeDisabled();
    resolver?.();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Salvar$/i })).toBeInTheDocument());
  });

  it('Cancelar fecha sem salvar', async () => {
    const user = userEvent.setup();
    const { onSave, onOpenChange } = setup();
    await user.click(screen.getByRole('button', { name: /Cancelar/i }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('reabrir com outro tenant redefine os campos e recolhe as seções', async () => {
    const user = userEvent.setup();
    holder.plans = PLANOS;
    holder.billing = BILLING;
    holder.ensureLoaded = vi.fn();
    const { rerender } = render(
      <EditTenantInfoModal
        open={false}
        onOpenChange={vi.fn()}
        tenant={makeTenant({ name: 'Acme' })}
        onSave={vi.fn()}
      />,
    );
    rerender(
      <EditTenantInfoModal
        open
        onOpenChange={vi.fn()}
        tenant={makeTenant({ name: 'Acme' })}
        onSave={vi.fn()}
      />,
    );
    await user.click(screen.getByRole('button', { name: /Identidade/i }));
    expect(screen.getByLabelText(/Razão social/i)).toBeInTheDocument();

    rerender(
      <EditTenantInfoModal
        open={false}
        onOpenChange={vi.fn()}
        tenant={makeTenant({ name: 'Outra', legal_name: 'Outra S.A.', cnpj: '11.111.111/1111-11' })}
        onSave={vi.fn()}
      />,
    );
    rerender(
      <EditTenantInfoModal
        open
        onOpenChange={vi.fn()}
        tenant={makeTenant({ name: 'Outra', legal_name: 'Outra S.A.', cnpj: '11.111.111/1111-11' })}
        onSave={vi.fn()}
      />,
    );
    expect(screen.getByRole('textbox', { name: /^Nome$/i })).toHaveValue('Outra');
    // Seções voltaram a colapsar no reabrir.
    expect(screen.queryByLabelText(/Razão social/i)).not.toBeInTheDocument();
  });
});
