import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PersonaCoreDataAccordions } from './PersonaCoreDataAccordions';
import type { PersonaProfile } from '@/features/users/types';

// Base mínima: só os campos demográficos fixos que o componente lê.
// Cast para PersonaProfile evita preencher o tipo completo.
function makeUser(overrides: Partial<PersonaProfile> = {}): PersonaProfile {
  return {
    idade: 30,
    escolaridade: 'Superior',
    sexo: 'Feminino',
    cargo: 'Analista',
    cidade: 'São Paulo',
    classe: 'B',
    bairro: 'Centro',
    rendaFamiliar: 'R$ 5.000',
    profissao: 'Designer',
    filhos: 0,
    idadeFilhos: '',
    estadoCivil: 'Solteiro',
    ...overrides,
  } as PersonaProfile;
}

describe('PersonaCoreDataAccordions', () => {
  it('renderiza atributos demográficos customizados na seção demográfica', () => {
    const user = makeUser({
      atributosDemograficos: [{ nome: 'Estado civil personalizado', valor: 'Casado' }],
    });
    render(<PersonaCoreDataAccordions user={user} />);

    // O conteúdo do accordion Radix só entra no DOM quando expandido.
    fireEvent.click(screen.getByText('Dados demográficos'));

    expect(screen.getByText('Estado civil personalizado')).toBeInTheDocument();
    expect(screen.getByText('Casado')).toBeInTheDocument();
  });

  it('renderiza a seção firmográfica com atributos customizados mesmo sem b2b', () => {
    const user = makeUser({
      atributosFirmograficos: [{ nome: 'Faturamento anual', valor: 'R$ 10-50M' }],
    });
    render(<PersonaCoreDataAccordions user={user} />);

    const trigger = screen.getByText('Dados firmográficos');
    expect(trigger).toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByText('Faturamento anual')).toBeInTheDocument();
    expect(screen.getByText('R$ 10-50M')).toBeInTheDocument();
  });

  it('sem atributos customizados e sem b2b: sem seção firmográfica e sem crash', () => {
    const user = makeUser();
    render(<PersonaCoreDataAccordions user={user} />);

    // Firmográficos ausente.
    expect(screen.queryByText('Dados firmográficos')).not.toBeInTheDocument();

    // Demográficos renderiza os campos fixos normalmente.
    fireEvent.click(screen.getByText('Dados demográficos'));
    expect(screen.getByText('Idade')).toBeInTheDocument();
    expect(screen.getByText('30 anos')).toBeInTheDocument();
  });
});
