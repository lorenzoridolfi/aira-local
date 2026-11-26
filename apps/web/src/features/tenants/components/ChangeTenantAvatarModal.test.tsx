import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { ChangeTenantAvatarModal } from './ChangeTenantAvatarModal';

function setup(over: Partial<React.ComponentProps<typeof ChangeTenantAvatarModal>> = {}) {
  const onSave = vi.fn(async () => {});
  const onOpenChange = vi.fn();
  const props = { open: true, onOpenChange, onSave, ...over };
  const view = render(<ChangeTenantAvatarModal {...props} />);
  return { onSave, onOpenChange, view, props };
}

const campo = () => screen.getByLabelText(/URL da imagem/i);
const salvar = () => screen.getByRole('button', { name: /^Salvar$/i });
const remover = () => screen.getByRole('button', { name: /Remover/i });

describe('ChangeTenantAvatarModal', () => {
  it('abre vazio quando o tenant não tem thumbnail, e Remover fica desabilitado', () => {
    setup();
    expect(campo()).toHaveValue('');
    expect(remover()).toBeDisabled();
  });

  it('abre com a URL atual e habilita Remover', () => {
    setup({ currentAvatar: 'https://cdn.acme.com/logo.png' });
    expect(campo()).toHaveValue('https://cdn.acme.com/logo.png');
    expect(remover()).toBeEnabled();
  });

  it('salva a URL digitada já sem espaços nas pontas e fecha', async () => {
    const user = userEvent.setup();
    const { onSave, onOpenChange } = setup();
    fireEvent.change(campo(), { target: { value: '  https://cdn.acme.com/novo.png  ' } });
    await user.click(salvar());
    expect(onSave).toHaveBeenCalledWith('https://cdn.acme.com/novo.png');
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('salvar com o campo vazio limpa a thumbnail', async () => {
    const user = userEvent.setup();
    const { onSave } = setup({ currentAvatar: 'https://cdn.acme.com/logo.png' });
    fireEvent.change(campo(), { target: { value: '   ' } });
    await user.click(salvar());
    expect(onSave).toHaveBeenCalledWith(undefined);
  });

  it('Remover limpa a thumbnail ignorando o que estiver no campo', async () => {
    const user = userEvent.setup();
    const { onSave, onOpenChange } = setup({ currentAvatar: 'https://cdn.acme.com/logo.png' });
    fireEvent.change(campo(), { target: { value: 'https://outra.com/x.png' } });
    await user.click(remover());
    expect(onSave).toHaveBeenCalledWith(undefined);
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('durante o salvamento os três botões ficam travados', async () => {
    const user = userEvent.setup();
    let resolver: (() => void) | undefined;
    const onSave = vi.fn(() => new Promise<void>((res) => { resolver = () => res(); }));
    setup({ onSave, currentAvatar: 'https://cdn.acme.com/logo.png' });
    await user.click(salvar());
    expect(await screen.findByRole('button', { name: /Salvando\.\.\./i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Cancelar/i })).toBeDisabled();
    expect(remover()).toBeDisabled();
    resolver?.();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Salvar$/i })).toBeEnabled());
  });

  it('Cancelar fecha sem salvar', async () => {
    const user = userEvent.setup();
    const { onSave, onOpenChange } = setup();
    await user.click(screen.getByRole('button', { name: /Cancelar/i }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('reabrir descarta a edição e volta à URL do tenant', () => {
    const onSave = vi.fn(async () => {});
    const onOpenChange = vi.fn();
    const props = { onOpenChange, onSave, currentAvatar: 'https://cdn.acme.com/logo.png' };
    const { rerender } = render(<ChangeTenantAvatarModal open {...props} />);
    fireEvent.change(campo(), { target: { value: 'https://rascunho.com/x.png' } });
    rerender(<ChangeTenantAvatarModal open={false} {...props} />);
    rerender(<ChangeTenantAvatarModal open {...props} />);
    expect(campo()).toHaveValue('https://cdn.acme.com/logo.png');
  });
});
