import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { PersonaExplorerModal } from './PersonaExplorerModal';
import type { PersonaProfile } from '@/features/users/types';
import type { PersonaGroup } from '../types';

vi.mock('@/lib/export-persona', () => ({ exportPDF: vi.fn() }));
// As seções do perfil têm teste próprio; aqui só interessam as ações do topo.
vi.mock('@/components/shared/PersonaProfileSections', () => ({
  PersonaProfileSections: () => null,
}));

const persona = { id: 'p1', nome: 'Ana Souza', profissao: 'Designer', idade: 30 } as PersonaProfile;
const grupo = { id: 'g1', label: 'Executivos', description: '' } as PersonaGroup;

// O modal abre no grupo; as ações ficam no perfil, então o teste abre na persona.
function abrir(props: Partial<Parameters<typeof PersonaExplorerModal>[0]> = {}) {
  render(
    <PersonaExplorerModal
      open
      onOpenChange={() => {}}
      cluster={grupo}
      users={[persona]}
      initialUserId="p1"
      {...props}
    />,
  );
}

describe('PersonaExplorerModal — ações do perfil', () => {
  it('por padrão mostra "Baixar"', () => {
    abrir();
    expect(screen.getByRole('button', { name: 'Baixar' })).toBeInTheDocument();
  });

  it('com onDeletePersona mostra "Excluir"', () => {
    abrir({ onDeletePersona: vi.fn(async () => {}) });
    expect(screen.getByRole('button', { name: 'Excluir' })).toBeInTheDocument();
  });

  // Personas em modo leitura (spec `personas-somente-leitura-tool-do-usuario`, PRO-09).
  it('sem permissão oculta "Baixar" e "Excluir"', () => {
    abrir({ canDownload: false });
    expect(screen.getAllByText('Ana Souza').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Baixar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Excluir' })).not.toBeInTheDocument();
  });
});
