import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { TemplatePreview } from './TemplatePreview';
import type { InviteTemplate } from '@/types/invite-template';

// MVP: variante MJV (SSO) ficou fora do escopo atual — testes do branch SSO
// removidos. Volta quando mjv-admin/mjv-member ganharem convite próprio.
const TEMPLATE: InviteTemplate = {
  greeting_admin: 'Olá, {{nome_admin}}',
  greeting_user: 'Olá, {{nome_destinatario}}',
  title_admin: 'Espaço pronto',
  title_user: 'Boas-vindas',
  body_admin: 'Você administra {{nome_cliente}} agora.',
  body_user: 'Você usa {{nome_cliente}} agora.',
  cta_label_admin: 'Acessar painel',
  cta_label_user: 'Entrar',
};

describe('TemplatePreview', () => {
  it('mostra campos do admin quando profile=admin', () => {
    render(<TemplatePreview template={TEMPLATE} profile="admin" />);
    expect(screen.getByText(/Olá, Bruno Lima/)).toBeInTheDocument();
    expect(screen.getByText('Espaço pronto')).toBeInTheDocument();
    expect(screen.getByText(/Você administra Itaú agora/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Acessar painel/i })).toBeInTheDocument();
  });

  it('mostra campos do user quando profile=user', () => {
    render(<TemplatePreview template={TEMPLATE} profile="user" />);
    expect(screen.getByText(/Olá, Carolina Sonda/)).toBeInTheDocument();
    expect(screen.getByText('Boas-vindas')).toBeInTheDocument();
    expect(screen.getByText(/Você usa Itaú agora/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Entrar/i })).toBeInTheDocument();
  });

  it('renderiza credencial (senha) e link CTA com sample data', () => {
    render(<TemplatePreview template={TEMPLATE} profile="admin" />);
    expect(screen.getByText(/Flint-9fn7kv-2026/)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Acessar painel/i });
    expect(link).toHaveAttribute('href', 'https://aira.mjv.com.br/setup/abc123');
  });
});
