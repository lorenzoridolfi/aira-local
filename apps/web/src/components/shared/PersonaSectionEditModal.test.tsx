import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PersonaSectionEditModal } from './PersonaSectionEditModal';
import type { PersonaProfile } from '@/features/users/types';

const persona = (over: Partial<PersonaProfile> = {}): PersonaProfile =>
  ({
    id: 'u1', nome: 'Ana Souza', idade: 34, sexo: 'Feminino', cidade: 'Recife',
    bairro: 'Boa Viagem', profissao: 'Designer', cargo: 'Sênior',
    escolaridade: 'Superior completo', rendaFamiliar: 'R$ 10k', classe: 'B1',
    estadoCivil: 'Casada', filhos: 2, idadeFilhos: '5 e 8',
    narrativa: {
      statusAtual: 'estável', timeline: [], relacionamentos: [],
      geracao: 'Y', referenciasCulturais: ['cinema', 'música'],
    },
    personalidade: {
      ocean: { openness: 0.8, conscientiousness: 0.6, extraversion: 0.4, agreeableness: 0.9, neuroticism: 0.2 },
      tomBase: 'calmo', estiloDecisao: 'analítico', toleranciaRisco: 'baixa',
      racionalidade: 'alta', comunicacao: ['direta'], valoresSchwartz: ['segurança'],
    },
    axiomas: {
      visaoMundo: 'otimista', valoresCentrais: ['família'], antiValores: ['mentira'],
      principiosEticos: ['honestidade'], prioridadesVida: ['saúde'],
    },
    conhecimento: {
      pontos: ['design'], expertTopics: ['UX'], intermediateTopics: ['código'],
      ignorantTopics: ['contabilidade'], velocidadeAprendizado: 'rápida',
      conscienciaMarca: 'alta',
    },
    ...over,
  }) as unknown as PersonaProfile;

const props = () => ({
  onClose: vi.fn(),
  onSave: vi.fn(),
  updateSectionField: vi.fn(),
});

function setup(section: string | null, form: PersonaProfile | null = persona()) {
  const p = props();
  render(
    <PersonaSectionEditModal
      editingSection={section}
      sectionEditForm={form}
      {...p}
    />,
  );
  return p;
}

/**
 * Os `Label` deste modal não têm `htmlFor` e os campos não têm `id`, então
 * `getByLabelText` não os encontra. A âncora estável é o container comum:
 * cada par vive num `div.flex-col`, com o label e o campo lado a lado.
 */
function campo(rotulo: string | RegExp): HTMLInputElement | HTMLTextAreaElement {
  const label = screen.getByText(rotulo);
  const grupo = label.parentElement!;
  const el = grupo.querySelector('input, textarea');
  if (!el) throw new Error(`Campo não encontrado para o rótulo ${String(rotulo)}`);
  return el as HTMLInputElement | HTMLTextAreaElement;
}

beforeEach(() => vi.clearAllMocks());

describe('PersonaSectionEditModal — abertura e rodapé', () => {
  it('sem seção, o modal não abre', () => {
    setup(null);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('o título traz o rótulo legível da seção', () => {
    setup('personalidade');
    expect(screen.getByText('Editar Personalidade (OCEAN Big Five)')).toBeInTheDocument();
  });

  it('sem formulário, o corpo fica vazio mas o rodapé continua', () => {
    setup('demografia', null);
    expect(screen.queryByText('Idade')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Salvar/i })).toBeInTheDocument();
  });

  it('Cancelar e Salvar chamam os callbacks do chamador', async () => {
    const user = userEvent.setup();
    const p = setup('demografia');
    await user.click(screen.getByRole('button', { name: /Cancelar/i }));
    expect(p.onClose).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /Salvar/i }));
    expect(p.onSave).toHaveBeenCalled();
  });

  it('fechar pelo overlay também chama onClose', async () => {
    const user = userEvent.setup();
    const p = setup('demografia');
    await user.keyboard('{Escape}');
    expect(p.onClose).toHaveBeenCalled();
  });
});

describe('PersonaSectionEditModal — demografia', () => {
  it('mostra os campos da ficha com os valores atuais', () => {
    setup('demografia');
    expect(campo('Idade')).toHaveValue(34);
    expect(campo('Gênero')).toHaveValue('Feminino');
    expect(campo('Cidade')).toHaveValue('Recife');
    expect(campo('Bairro')).toHaveValue('Boa Viagem');
    expect(campo('Profissão')).toHaveValue('Designer');
    expect(campo('Cargo')).toHaveValue('Sênior');
    expect(campo('Renda Familiar')).toHaveValue('R$ 10k');
    expect(campo('Idade dos Filhos')).toHaveValue('5 e 8');
  });

  it('os campos numéricos são convertidos para número', () => {
    const p = setup('demografia');
    fireEvent.change(campo('Idade'), { target: { value: '41' } });
    expect(p.updateSectionField).toHaveBeenCalledWith('idade', 41);
    fireEvent.change(campo('Filhos'), { target: { value: '3' } });
    expect(p.updateSectionField).toHaveBeenCalledWith('filhos', 3);
  });

  it('os campos de texto vão como string', () => {
    const p = setup('demografia');
    fireEvent.change(campo('Cidade'), { target: { value: 'Olinda' } });
    expect(p.updateSectionField).toHaveBeenCalledWith('cidade', 'Olinda');
    fireEvent.change(campo('Profissão'), { target: { value: 'Arquiteta' } });
    expect(p.updateSectionField).toHaveBeenCalledWith('profissao', 'Arquiteta');
  });

  it('os três selects mostram a seleção atual', () => {
    setup('demografia');
    const combos = screen.getAllByRole('combobox');
    expect(combos).toHaveLength(3);
    expect(combos[0]).toHaveTextContent('Superior completo');
    expect(combos[1]).toHaveTextContent('Classe B1');
    expect(combos[2]).toHaveTextContent('Casada');
  });

  it('nenhuma outra seção é renderizada junto', () => {
    setup('demografia');
    expect(screen.queryByText('Status Atual')).not.toBeInTheDocument();
    expect(screen.queryByText(/OCEAN Big Five/)).not.toBeInTheDocument();
  });

  it('escolher uma escolaridade no select propaga o novo valor', async () => {
    const user = userEvent.setup();
    const p = setup('demografia');
    await user.click(screen.getAllByRole('combobox')[0]!);
    await user.click(await screen.findByRole('option', { name: 'Mestrado' }));
    expect(p.updateSectionField).toHaveBeenCalledWith('escolaridade', 'Mestrado');
  });

  it('escolher uma classe social propaga só a letra, sem o prefixo "Classe"', async () => {
    const user = userEvent.setup();
    const p = setup('demografia');
    await user.click(screen.getAllByRole('combobox')[1]!);
    await user.click(await screen.findByRole('option', { name: 'Classe C1' }));
    expect(p.updateSectionField).toHaveBeenCalledWith('classe', 'C1');
  });

  it('escolher o estado civil propaga o novo valor', async () => {
    const user = userEvent.setup();
    const p = setup('demografia');
    await user.click(screen.getAllByRole('combobox')[2]!);
    await user.click(await screen.findByRole('option', { name: 'Viúvo' }));
    expect(p.updateSectionField).toHaveBeenCalledWith('estadoCivil', 'Viúvo');
  });
});

describe('PersonaSectionEditModal — objeto presente com campo ausente', () => {
  // Ramo diferente do "objeto inteiro ausente": aqui o `?.` passa e quem
  // responde é o `??` da direita. São dois caminhos distintos no mesmo
  // operador encadeado, e o Sonar conta os dois.
  it('narrativa vazia usa os fallbacks campo a campo', () => {
    setup('narrativa', persona({ narrativa: {} } as unknown as Partial<PersonaProfile>));
    expect(campo('Status Atual')).toHaveValue('');
    expect(campo('Geração')).toHaveValue('');
    expect(campo(/Referências Culturais/)).toHaveValue('');
  });

  it('personalidade sem ocean zera os cinco traços', () => {
    setup('personalidade', persona({
      personalidade: { tomBase: 'seco' },
    } as unknown as Partial<PersonaProfile>));
    expect(campo('Abertura')).toHaveValue(0);
    expect(campo('Neuroticismo')).toHaveValue(0);
    expect(campo('Tom Base')).toHaveValue('seco');
    expect(campo(/Valores de Schwartz/)).toHaveValue('');
  });

  it('ocean presente mas com traço faltando cai em zero só naquele traço', () => {
    setup('personalidade', persona({
      personalidade: { ocean: { openness: 0.5 } },
    } as unknown as Partial<PersonaProfile>));
    expect(campo('Abertura')).toHaveValue(0.5);
    expect(campo('Conscienciosidade')).toHaveValue(0);
  });

  it('axiomas vazio esvazia os cinco campos', () => {
    setup('axiomas', persona({ axiomas: {} } as unknown as Partial<PersonaProfile>));
    expect(campo('Visão de Mundo')).toHaveValue('');
    expect(campo(/Anti-valores/)).toHaveValue('');
    expect(campo(/Prioridades de Vida/)).toHaveValue('');
  });

  it('conhecimento vazio esvazia as quatro listas e os dois textos', () => {
    setup('conhecimento', persona({ conhecimento: {} } as unknown as Partial<PersonaProfile>));
    expect(campo(/Tópicos Especialista/)).toHaveValue('');
    expect(campo(/Conhecimento Intermediário/)).toHaveValue('');
    expect(campo(/Desconhece/)).toHaveValue('');
    expect(campo(/Consciência de Marca/)).toHaveValue('');
  });
});

describe('PersonaSectionEditModal — narrativa', () => {
  it('mostra status, geração e as referências como lista separada por vírgula', () => {
    setup('narrativa');
    expect(campo('Status Atual')).toHaveValue('estável');
    expect(campo('Geração')).toHaveValue('Y');
    expect(campo(/Referências Culturais/)).toHaveValue('cinema, música');
  });

  it('editar as referências devolve um array já limpo', () => {
    const p = setup('narrativa');
    fireEvent.change(campo(/Referências Culturais/), {
      target: { value: ' teatro ,, cinema ,  ' },
    });
    expect(p.updateSectionField).toHaveBeenCalledWith(
      'narrativa.referenciasCulturais',
      ['teatro', 'cinema'],
    );
  });

  it('narrativa ausente cai nos valores vazios sem quebrar', () => {
    setup('narrativa', persona({ narrativa: undefined } as Partial<PersonaProfile>));
    expect(campo('Status Atual')).toHaveValue('');
    expect(campo('Geração')).toHaveValue('');
    expect(campo(/Referências Culturais/)).toHaveValue('');
  });
});

describe('PersonaSectionEditModal — personalidade', () => {
  it('mostra os cinco traços OCEAN com os valores atuais', () => {
    setup('personalidade');
    expect(campo('Abertura')).toHaveValue(0.8);
    expect(campo('Conscienciosidade')).toHaveValue(0.6);
    expect(campo('Extroversão')).toHaveValue(0.4);
    expect(campo('Amabilidade')).toHaveValue(0.9);
    expect(campo('Neuroticismo')).toHaveValue(0.2);
  });

  it('editar um traço envia o caminho aninhado e um número', () => {
    const p = setup('personalidade');
    fireEvent.change(campo('Abertura'), { target: { value: '0.35' } });
    expect(p.updateSectionField).toHaveBeenCalledWith('personalidade.ocean.openness', 0.35);
  });

  it('mostra os quatro campos de estilo e as duas listas', () => {
    setup('personalidade');
    expect(campo('Tom Base')).toHaveValue('calmo');
    expect(campo('Estilo de Decisão')).toHaveValue('analítico');
    expect(campo('Tolerância a Risco')).toHaveValue('baixa');
    expect(campo('Racionalidade')).toHaveValue('alta');
    expect(campo(/Comunicação/)).toHaveValue('direta');
    expect(campo(/Valores de Schwartz/)).toHaveValue('segurança');
  });

  it('personalidade ausente zera os traços e esvazia o resto', () => {
    setup('personalidade', persona({ personalidade: undefined } as Partial<PersonaProfile>));
    expect(campo('Abertura')).toHaveValue(0);
    expect(campo('Tom Base')).toHaveValue('');
    expect(campo(/Comunicação/)).toHaveValue('');
  });
});

describe('PersonaSectionEditModal — axiomas', () => {
  it('mostra a visão de mundo e as quatro listas', () => {
    setup('axiomas');
    expect(campo('Visão de Mundo')).toHaveValue('otimista');
    expect(campo(/Valores Centrais/)).toHaveValue('família');
    expect(campo(/Anti-valores/)).toHaveValue('mentira');
    expect(campo(/Princípios Éticos/)).toHaveValue('honestidade');
    expect(campo(/Prioridades de Vida/)).toHaveValue('saúde');
  });

  it('editar uma lista envia o array', () => {
    const p = setup('axiomas');
    fireEvent.change(campo(/Valores Centrais/), { target: { value: 'trabalho, arte' } });
    expect(p.updateSectionField).toHaveBeenCalledWith('axiomas.valoresCentrais', ['trabalho', 'arte']);
  });

  it('axiomas ausentes esvaziam todos os campos', () => {
    setup('axiomas', persona({ axiomas: undefined } as Partial<PersonaProfile>));
    expect(campo('Visão de Mundo')).toHaveValue('');
    expect(campo(/Valores Centrais/)).toHaveValue('');
  });
});

describe('PersonaSectionEditModal — conhecimento', () => {
  it('mostra as quatro listas de tópicos e os dois campos de texto', () => {
    setup('conhecimento');
    expect(campo(/Pontos de conhecimento/)).toHaveValue('design');
    expect(campo(/Tópicos Especialista/)).toHaveValue('UX');
    expect(campo(/Conhecimento Intermediário/)).toHaveValue('código');
    expect(campo(/Desconhece/)).toHaveValue('contabilidade');
    expect(campo(/Velocidade de Aprendizado/)).toHaveValue('rápida');
    expect(campo(/Consciência de Marca/)).toHaveValue('alta');
  });

  it('editar tópicos envia o array limpo', () => {
    const p = setup('conhecimento');
    fireEvent.change(campo(/Tópicos Especialista/), { target: { value: 'UX, Pesquisa' } });
    expect(p.updateSectionField).toHaveBeenCalledWith(
      'conhecimento.expertTopics',
      ['UX', 'Pesquisa'],
    );
  });

  it('conhecimento ausente esvazia tudo', () => {
    setup('conhecimento', persona({ conhecimento: undefined } as Partial<PersonaProfile>));
    expect(campo(/Pontos de conhecimento/)).toHaveValue('');
    expect(campo(/Velocidade de Aprendizado/)).toHaveValue('');
  });
});
