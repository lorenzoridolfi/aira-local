import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { usePersonaEditing, sectionLabels } from './use-persona-editing';
import type { PersonaProfile } from '@/features/users/types';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const { toast } = await import('sonner');

const persona = (over: Partial<PersonaProfile> = {}): PersonaProfile =>
  ({
    id: 'u1', nome: 'Ana Souza', idade: 34, sexo: 'Feminino', cidade: 'Recife',
    bairro: 'Boa Viagem', profissao: 'Designer', cargo: 'Sênior',
    escolaridade: 'Superior completo', rendaFamiliar: 'R$ 10k',
    classe: 'B', estadoCivil: 'Casada', filhos: 2, idadeFilhos: '5 e 8',
    narrativa: {
      statusAtual: 'estável', timeline: [{ ano: 2020, evento: 'mudou de cidade' }],
      relacionamentos: ['marido'], geracao: 'Y', referenciasCulturais: ['cinema'],
    },
    personalidade: {
      ocean: { openness: 4, conscientiousness: 3, extraversion: 2, agreeableness: 5, neuroticism: 1 },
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

/**
 * O hook não guarda a lista: recebe `users` + `setUsers` do chamador. Este
 * harness mantém a lista num estado externo simulado, para que os `setUsers`
 * com updater funcional possam ser observados.
 */
function montar(inicial: PersonaProfile[] = [persona()], viewing: PersonaProfile | null = null) {
  let users = inicial;
  const setUsers = vi.fn((arg: unknown) => {
    users = typeof arg === 'function'
      ? (arg as (p: PersonaProfile[]) => PersonaProfile[])(users)
      : (arg as PersonaProfile[]);
  });
  const view = renderHook(
    ({ viewingUser }) => usePersonaEditing({ users, setUsers, viewingUser }),
    { initialProps: { viewingUser: viewing } },
  );
  return { ...view, setUsers, lista: () => users };
}

beforeEach(() => {
  vi.mocked(toast.success).mockClear();
});

describe('usePersonaEditing — edição da persona inteira', () => {
  it('nasce sem nada em edição', () => {
    const { result } = montar();
    expect(result.current.editingUser).toBeNull();
    expect(result.current.editForm).toBeNull();
    expect(result.current.deletingUser).toBeNull();
  });

  it('abrir a edição clona a persona no formulário', () => {
    const alvo = persona();
    const { result } = montar([alvo]);
    act(() => result.current.handleOpenEdit(alvo));
    expect(result.current.editingUser).toBe(alvo);
    expect(result.current.editForm).toEqual(alvo);
    // Clone, não a mesma referência — editar o form não pode sujar a lista.
    expect(result.current.editForm).not.toBe(alvo);
  });

  it('alterar um campo mexe só no formulário', () => {
    const alvo = persona();
    const { result, lista } = montar([alvo]);
    act(() => result.current.handleOpenEdit(alvo));
    act(() => result.current.updateEditField('nome', 'Ana Paula'));
    expect(result.current.editForm?.nome).toBe('Ana Paula');
    expect(lista()[0]!.nome).toBe('Ana Souza');
  });

  it('alterar campo sem edição aberta não faz nada', () => {
    const { result } = montar();
    act(() => result.current.updateEditField('nome', 'X'));
    expect(result.current.editForm).toBeNull();
  });

  it('salvar aplica na lista, fecha e avisa', () => {
    const alvo = persona();
    const { result, lista } = montar([alvo, persona({ id: 'u2', nome: 'Bruno' })]);
    act(() => result.current.handleOpenEdit(alvo));
    act(() => result.current.updateEditField('nome', 'Ana Paula'));
    act(() => result.current.handleSaveEdit());

    expect(lista()[0]!.nome).toBe('Ana Paula');
    expect(lista()[1]!.nome).toBe('Bruno');
    expect(result.current.editingUser).toBeNull();
    expect(result.current.editForm).toBeNull();
    expect(toast.success).toHaveBeenCalledWith('Persona atualizada', {
      description: 'Ana Paula foi editada com sucesso.',
    });
  });

  it('salvar sem formulário aberto é no-op', () => {
    const { result, setUsers } = montar();
    act(() => result.current.handleSaveEdit());
    expect(setUsers).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('fechar a edição descarta o rascunho', () => {
    const alvo = persona();
    const { result, lista } = montar([alvo]);
    act(() => result.current.handleOpenEdit(alvo));
    act(() => result.current.updateEditField('nome', 'Descartar'));
    act(() => result.current.closeEdit());
    expect(result.current.editForm).toBeNull();
    expect(lista()[0]!.nome).toBe('Ana Souza');
  });
});

describe('usePersonaEditing — exclusão da persona', () => {
  it('confirmar remove da lista e avisa com o nome', () => {
    const alvo = persona();
    const { result, lista } = montar([alvo, persona({ id: 'u2', nome: 'Bruno' })]);
    act(() => result.current.setDeletingUser(alvo));
    act(() => result.current.handleConfirmDelete());

    expect(lista().map((u) => u.id)).toEqual(['u2']);
    expect(result.current.deletingUser).toBeNull();
    expect(toast.success).toHaveBeenCalledWith('Persona removida', {
      description: 'Ana Souza foi excluída da lista.',
    });
  });

  it('confirmar sem alvo selecionado é no-op', () => {
    const { result, setUsers } = montar();
    act(() => result.current.handleConfirmDelete());
    expect(setUsers).not.toHaveBeenCalled();
  });
});

describe('usePersonaEditing — edição por seção', () => {
  it('abrir sem persona em visualização é no-op', () => {
    const { result } = montar([persona()], null);
    act(() => result.current.handleOpenSectionEdit('demografia'));
    expect(result.current.editingSection).toBeNull();
    expect(result.current.sectionEditForm).toBeNull();
  });

  it('abrir com persona em visualização faz cópia PROFUNDA', () => {
    const alvo = persona();
    const { result } = montar([alvo], alvo);
    act(() => result.current.handleOpenSectionEdit('personalidade'));
    expect(result.current.editingSection).toBe('personalidade');
    expect(result.current.sectionEditForm).toEqual(alvo);
    // Profunda: o objeto aninhado também é outro.
    expect(result.current.sectionEditForm!.personalidade).not.toBe(alvo.personalidade);
  });

  it('updateSectionField escreve em caminho aninhado', () => {
    const alvo = persona();
    const { result } = montar([alvo], alvo);
    act(() => result.current.handleOpenSectionEdit('personalidade'));
    act(() => result.current.updateSectionField('personalidade.ocean.openness', 1));
    expect(result.current.sectionEditForm!.personalidade.ocean.openness).toBe(1);
    // A persona original segue intacta.
    expect(alvo.personalidade.ocean.openness).toBe(4);
  });

  it('updateSectionField cria os níveis que faltam no caminho', () => {
    const alvo = persona();
    const { result } = montar([alvo], alvo);
    act(() => result.current.handleOpenSectionEdit('demografia'));
    act(() => result.current.updateSectionField('novo.nivel.profundo', 'ok'));
    const form = result.current.sectionEditForm as unknown as Record<string, Record<string, Record<string, string>>>;
    expect(form.novo.nivel.profundo).toBe('ok');
  });

  it('updateSectionField com caminho de uma chave só', () => {
    const alvo = persona();
    const { result } = montar([alvo], alvo);
    act(() => result.current.handleOpenSectionEdit('demografia'));
    act(() => result.current.updateSectionField('nome', 'Renomeada'));
    expect(result.current.sectionEditForm!.nome).toBe('Renomeada');
  });

  it('updateSectionField sem formulário aberto é no-op', () => {
    const { result } = montar();
    act(() => result.current.updateSectionField('nome', 'X'));
    expect(result.current.sectionEditForm).toBeNull();
  });

  it('salvar a seção aplica na lista e avisa com o rótulo da seção', () => {
    const alvo = persona();
    const { result, lista } = montar([alvo], alvo);
    act(() => result.current.handleOpenSectionEdit('axiomas'));
    act(() => result.current.updateSectionField('axiomas.visaoMundo', 'pessimista'));
    act(() => result.current.handleSaveSectionEdit());

    expect(lista()[0]!.axiomas.visaoMundo).toBe('pessimista');
    expect(toast.success).toHaveBeenCalledWith('Axiomas e Valores atualizada');
    expect(result.current.editingSection).toBeNull();
    expect(result.current.sectionEditForm).toBeNull();
  });

  it('salvar seção sem formulário aberto é no-op', () => {
    const { result, setUsers } = montar();
    act(() => result.current.handleSaveSectionEdit());
    expect(setUsers).not.toHaveBeenCalled();
  });

  it('fechar a edição de seção descarta o rascunho', () => {
    const alvo = persona();
    const { result, lista } = montar([alvo], alvo);
    act(() => result.current.handleOpenSectionEdit('axiomas'));
    act(() => result.current.updateSectionField('axiomas.visaoMundo', 'descartar'));
    act(() => result.current.closeSectionEdit());
    expect(result.current.sectionEditForm).toBeNull();
    expect(lista()[0]!.axiomas.visaoMundo).toBe('otimista');
  });
});

describe('usePersonaEditing — exclusão por seção', () => {
  it('demografia volta aos valores neutros', () => {
    const alvo = persona();
    const { result, lista } = montar([alvo], alvo);
    act(() => result.current.setDeletingSection('demografia'));
    act(() => result.current.handleConfirmDeleteSection());

    const atualizada = lista()[0]!;
    expect(atualizada.idade).toBe(0);
    expect(atualizada.cidade).toBe('');
    expect(atualizada.profissao).toBe('');
    expect(atualizada.filhos).toBe(0);
    // O nome NÃO faz parte da demografia e sobrevive.
    expect(atualizada.nome).toBe('Ana Souza');
    expect(toast.success).toHaveBeenCalledWith('Demografia removida');
  });

  it('narrativa é zerada com as listas vazias', () => {
    const alvo = persona();
    const { result, lista } = montar([alvo], alvo);
    act(() => result.current.setDeletingSection('narrativa'));
    act(() => result.current.handleConfirmDeleteSection());
    expect(lista()[0]!.narrativa).toEqual({
      statusAtual: '', timeline: [], relacionamentos: [], geracao: '', referenciasCulturais: [],
    });
  });

  it('personalidade volta com o OCEAN em zero', () => {
    const alvo = persona();
    const { result, lista } = montar([alvo], alvo);
    act(() => result.current.setDeletingSection('personalidade'));
    act(() => result.current.handleConfirmDeleteSection());
    expect(lista()[0]!.personalidade.ocean).toEqual({
      openness: 0, conscientiousness: 0, extraversion: 0, agreeableness: 0, neuroticism: 0,
    });
    expect(toast.success).toHaveBeenCalledWith('Personalidade (OCEAN Big Five) removida');
  });

  it('axiomas e conhecimento também são zerados', () => {
    const alvo = persona();
    const primeiro = montar([alvo], alvo);
    act(() => primeiro.result.current.setDeletingSection('axiomas'));
    act(() => primeiro.result.current.handleConfirmDeleteSection());
    expect(primeiro.lista()[0]!.axiomas.valoresCentrais).toEqual([]);

    const segundo = montar([alvo], alvo);
    act(() => segundo.result.current.setDeletingSection('conhecimento'));
    act(() => segundo.result.current.handleConfirmDeleteSection());
    expect(segundo.lista()[0]!.conhecimento.expertTopics).toEqual([]);
  });

  it('sem seção marcada ou sem persona em visualização, é no-op', () => {
    const alvo = persona();
    const semSecao = montar([alvo], alvo);
    act(() => semSecao.result.current.handleConfirmDeleteSection());
    expect(semSecao.setUsers).not.toHaveBeenCalled();

    const semPersona = montar([alvo], null);
    act(() => semPersona.result.current.setDeletingSection('demografia'));
    act(() => semPersona.result.current.handleConfirmDeleteSection());
    expect(semPersona.setUsers).not.toHaveBeenCalled();
  });

  it('seção desconhecida não altera nada além de limpar a marcação', () => {
    const alvo = persona();
    const { result, lista } = montar([alvo], alvo);
    act(() => result.current.setDeletingSection('inexistente'));
    act(() => result.current.handleConfirmDeleteSection());
    expect(lista()[0]!.idade).toBe(34);
    expect(result.current.deletingSection).toBeNull();
  });
});

describe('sectionLabels', () => {
  it('cobre as cinco seções editáveis da ficha', () => {
    expect(Object.keys(sectionLabels)).toEqual([
      'demografia', 'narrativa', 'personalidade', 'axiomas', 'conhecimento',
    ]);
  });
});
