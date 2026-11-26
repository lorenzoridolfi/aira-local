import { describe, it, expect, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { SlashEditor } from './SlashEditor';

const CMDS = [
  { id: 'squad-innovation', label: 'Inovação', description: 'Time original' },
  { id: 'squad-innovation-v2', label: 'Inovação v2', description: 'Revisão' },
];

/* Smoke de runtime: o editor Tiptap precisa montar sem lançar (imports/config
   corretos) e expor um contenteditable. A interação do "/" + token inline é
   validada no app rodando (jsdom não dirige bem o ProseMirror/suggestion). */
describe('SlashEditor (smoke)', () => {
  it('monta o editor Tiptap sem erro e expõe um contenteditable', async () => {
    const { container } = render(<SlashEditor commands={CMDS} placeholder="Qual desafio?" />);
    await waitFor(() => expect(container.querySelector('[contenteditable="true"]')).not.toBeNull());
  });

  it('respeita disabled (contenteditable=false)', async () => {
    const { container } = render(<SlashEditor commands={CMDS} placeholder="x" disabled />);
    await waitFor(() => expect(container.querySelector('[contenteditable]')).not.toBeNull());
    expect(container.querySelector('[contenteditable="true"]')).toBeNull();
  });

  it('não dispara onSubmit ao montar', async () => {
    const onSubmit = vi.fn();
    const { container } = render(
      <SlashEditor commands={CMDS} placeholder="x" onSubmit={onSubmit} />
    );
    await waitFor(() => expect(container.querySelector('[contenteditable]')).not.toBeNull());
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
