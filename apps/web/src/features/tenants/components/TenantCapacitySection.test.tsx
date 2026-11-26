import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Accordion } from '@aira/ui/components/accordion';

import type { Tenant } from '../types';
import { TenantCapacitySection } from './TenantCapacitySection';

function makeTenant(overrides: Partial<Tenant> = {}): Tenant {
  return {
    id: 'tenant-1',
    name: 'Cliente Um',
    slug: 'cliente-um',
    status: 'ativo',
    member_count: 3,
    workspace_count: 1,
    seats_limit: 10,
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as Tenant;
}

const TOOLS_ON = { personas_sinteticas: true, workspaces: true, ai_squad: true, pesquisa_quali: true };

// A seção é um AccordionItem: precisa do Accordion pai, como no OperationsPanel.
function renderSection(tenant: Tenant, onUpdate = vi.fn().mockResolvedValue(undefined)) {
  render(
    <Accordion type="multiple" defaultValue={['capacidade']}>
      <TenantCapacitySection tenant={tenant} onUpdate={onUpdate} />
    </Accordion>,
  );
  return onUpdate;
}

const campo = (nome: RegExp) => screen.getByRole('textbox', { name: nome });

describe('TenantCapacitySection — visibilidade', () => {
  it('com Personas e Quali ligadas mostra os três tetos', () => {
    renderSection(makeTenant({ tools_enabled: TOOLS_ON }));
    expect(campo(/grupos de persona/i)).toBeInTheDocument();
    expect(campo(/personas por grupo/i)).toBeInTheDocument();
    expect(campo(/pesquisas quali/i)).toBeInTheDocument();
  });

  it('sem tools_enabled (default tudo ligado) mostra os três tetos', () => {
    renderSection(makeTenant());
    expect(screen.getAllByRole('textbox')).toHaveLength(3);
  });

  it('Quali desligada esconde só o teto de pesquisas', () => {
    renderSection(makeTenant({ tools_enabled: { ...TOOLS_ON, pesquisa_quali: false } }));
    expect(campo(/grupos de persona/i)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /pesquisas quali/i })).not.toBeInTheDocument();
  });

  it('Personas desligada esconde os tetos de persona e mantém o da Quali', () => {
    renderSection(makeTenant({ tools_enabled: { ...TOOLS_ON, personas_sinteticas: false } }));
    expect(screen.queryByRole('textbox', { name: /grupos de persona/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /personas por grupo/i })).not.toBeInTheDocument();
    expect(campo(/pesquisas quali/i)).toBeInTheDocument();
  });

  it('sem Personas nem Quali a seção não aparece', () => {
    renderSection(makeTenant({
      tools_enabled: { ...TOOLS_ON, personas_sinteticas: false, pesquisa_quali: false },
    }));
    expect(screen.queryByRole('button', { name: /capacidade/i })).not.toBeInTheDocument();
  });
});

describe('TenantCapacitySection — edição', () => {
  it('mostra os tetos gravados e vazio para ilimitado', () => {
    renderSection(makeTenant({
      tools_enabled: TOOLS_ON,
      capacity_limits: { personas_grupos_max: 5, personas_por_grupo_max: null, pesquisas_quali_max: 2 },
    }));
    expect(campo(/grupos de persona/i)).toHaveValue('5');
    expect(campo(/personas por grupo/i)).toHaveValue('');
    expect(campo(/personas por grupo/i)).toHaveAttribute('placeholder', 'Ilimitado');
    expect(campo(/pesquisas quali/i)).toHaveValue('2');
  });

  it('Salvar e Cancelar ficam desabilitados sem alteração', () => {
    renderSection(makeTenant({ tools_enabled: TOOLS_ON }));
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
  });

  it('salva os três tetos, com vazio virando null', async () => {
    const user = userEvent.setup();
    const onUpdate = renderSection(makeTenant({
      tools_enabled: TOOLS_ON,
      capacity_limits: { personas_grupos_max: 5, personas_por_grupo_max: 20, pesquisas_quali_max: null },
    }));

    await user.clear(campo(/grupos de persona/i));
    await user.type(campo(/grupos de persona/i), '8');
    await user.clear(campo(/personas por grupo/i));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(onUpdate).toHaveBeenCalledWith({
      capacity_limits: { personas_grupos_max: 8, personas_por_grupo_max: null, pesquisas_quali_max: null },
    });
  });

  it('o save mantém o teto de um campo oculto', async () => {
    const user = userEvent.setup();
    const onUpdate = renderSection(makeTenant({
      tools_enabled: { ...TOOLS_ON, pesquisa_quali: false },
      capacity_limits: { personas_grupos_max: null, personas_por_grupo_max: null, pesquisas_quali_max: 4 },
    }));

    await user.type(campo(/grupos de persona/i), '3');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(onUpdate).toHaveBeenCalledWith({
      capacity_limits: { personas_grupos_max: 3, personas_por_grupo_max: null, pesquisas_quali_max: 4 },
    });
  });

  it.each([
    ['zero', '0', /maior que zero/i],
    ['decimal', '2,5', /número inteiro/i],
    ['texto', 'abc', /número inteiro/i],
    ['acima do máximo', '100001', /no máximo/i],
  ])('valor %s mostra erro e bloqueia o Salvar', async (_caso, valor, mensagem) => {
    const user = userEvent.setup();
    const onUpdate = renderSection(makeTenant({ tools_enabled: TOOLS_ON }));

    await user.type(campo(/grupos de persona/i), valor);

    expect(screen.getByRole('alert')).toHaveTextContent(mensagem);
    expect(campo(/grupos de persona/i)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('Cancelar restaura os valores gravados', async () => {
    const user = userEvent.setup();
    renderSection(makeTenant({
      tools_enabled: TOOLS_ON,
      capacity_limits: { personas_grupos_max: 5, personas_por_grupo_max: null, pesquisas_quali_max: null },
    }));

    await user.clear(campo(/grupos de persona/i));
    await user.type(campo(/grupos de persona/i), '9');
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(campo(/grupos de persona/i)).toHaveValue('5');
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  });

  it('falha no save mantém a edição na tela', async () => {
    const user = userEvent.setup();
    const onUpdate = renderSection(
      makeTenant({ tools_enabled: TOOLS_ON }),
      vi.fn().mockRejectedValue(new Error('boom')),
    );

    await user.type(campo(/grupos de persona/i), '7');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(campo(/grupos de persona/i)).toHaveValue('7');
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled();
  });
});
