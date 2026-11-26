/** Criar o squad em branco na v3 (`POST /squad/v1/squads`) antes da loja. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError, apiFetch } from '@/lib/api';

import {
  corpoDoSquadNovo,
  criarSquadV3,
  NOME_DO_SQUAD_SEM_NOME,
  comOSlugDoBanco,
  persistirSquadNovo,
  slugDoNome,
  slugsDoAcervo,
  TENTATIVAS_DE_SLUG,
  type SquadCorpoV3,
} from './criar-squad-v3';
import type { StudioRecipe, StudioSquad } from './studio-types';

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  apiFetch: vi.fn(),
}));
const fetchMock = vi.mocked(apiFetch);

beforeEach(() => fetchMock.mockReset());

const RECEITA: StudioRecipe = {
  slug: 'squad-novo-receita',
  name: '',
  backbone: '',
  readoutTemplate: null,
  roles: [],
  phases: [],
};

const SQUAD: StudioSquad = {
  slug: 'squad-novo',
  name: '',
  recipeSlug: 'squad-novo-receita',
  description: '',
  language: 'pt-BR',
  orchestratorTitle: 'Orquestrador',
  orchestratorType: null,
  lifecycle: 'draft',
  origin: 'panel',
  synthesizerAgent: null,
  qualityGate: { enabled: null, rubric: null, grounding: null, judgeModel: null, samples: null },
  context: '',
  posture: [],
  rationale: {},
  members: [],
  audience: { tenantIds: ['tenant-itau'], allClients: false },
};

/** As chaves de `SquadCorpo` (v3/schemas.py) — `extra="forbid"`: nem uma a mais. */
const CHAVES_DO_CORPO = [
  'slug',
  'name',
  'description',
  'language',
  'orchestrator_title',
  'context',
  'posture',
  'backbone',
  'recipe_origin',
  'quality_gate_enabled',
  'objective_goal',
  'objective_decision',
  'objective_truth',
  'context_strategic',
  'roles',
  'phases',
  'members',
  'quality_gate_rubric',
  'readout_template',
  'synthesizer_fallback_agent_slug',
].sort();

describe('corpoDoSquadNovo', () => {
  it('o squad em branco vira o corpo da v3, só com as chaves que ela aceita', () => {
    const corpo = corpoDoSquadNovo(SQUAD, RECEITA);
    expect(Object.keys(corpo).sort()).toEqual(CHAVES_DO_CORPO);
    expect(corpo).toEqual({
      slug: 'squad-novo',
      name: NOME_DO_SQUAD_SEM_NOME,
      description: null,
      language: 'pt-BR',
      orchestrator_title: 'Orquestrador',
      context: null,
      posture: [],
      backbone: null,
      recipe_origin: null,
      quality_gate_enabled: false,
      objective_goal: null,
      objective_decision: null,
      objective_truth: null,
      context_strategic: null,
      roles: [],
      phases: [],
      members: [],
      quality_gate_rubric: null,
      readout_template: null,
      synthesizer_fallback_agent_slug: null,
    });
    // A audiência é da loja: o corpo compartilhado não a carrega.
    expect(corpo).not.toHaveProperty('audience');
  });

  it('nome em branco (ou só espaços) vai como "Novo squad"; nome dado vai como está', () => {
    expect(corpoDoSquadNovo({ ...SQUAD, name: '   ' }, RECEITA).name).toBe('Novo squad');
    expect(corpoDoSquadNovo({ ...SQUAD, name: 'Comitê' }, RECEITA).name).toBe('Comitê');
  });

  it('a decisão e o texto do alvo vão para objective_decision e context_strategic', () => {
    const corpo = corpoDoSquadNovo(
      {
        ...SQUAD,
        objectiveChain: { goal: '', decision: 'Abrir loja em Recife?', truth: '' },
        contextStrategic: 'Decidir: Abrir loja em Recife?',
      },
      RECEITA,
    );
    expect(corpo.objective_decision).toBe('Abrir loja em Recife?');
    expect(corpo.context_strategic).toBe('Decidir: Abrir loja em Recife?');
    expect(corpo.objective_goal).toBeNull();
    expect(corpo.objective_truth).toBeNull();
  });
});

const corpoPara = (slug: string): SquadCorpoV3 => corpoDoSquadNovo({ ...SQUAD, slug }, RECEITA);
/** O mesmo candidato do hook: `squad-novo`, depois `-2`, `-3`… pelos recusados. */
const proximo = (recusados: readonly string[]) =>
  recusados.length === 0 ? 'squad-novo' : `squad-novo-${recusados.length + 1}`;

function corpoDaChamada(n: number) {
  const [caminho, init] = fetchMock.mock.calls[n] as [string, RequestInit & { token: string }];
  return { caminho, init, corpo: JSON.parse(init.body as string) as SquadCorpoV3 };
}

describe('criarSquadV3', () => {
  it('POST no acervo com o token; devolve o slug aceito', async () => {
    fetchMock.mockResolvedValueOnce({ slug: 'squad-novo', version: 1, status: 'draft', acao: 'criar_identidade' });

    expect(await criarSquadV3(proximo, corpoPara, 'tok')).toEqual({ ok: true, slug: 'squad-novo', versao: 1 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const { caminho, init, corpo } = corpoDaChamada(0);
    expect(caminho).toBe('/squad/v1/squads');
    expect(init.method).toBe('POST');
    expect(init.token).toBe('tok');
    expect(corpo.slug).toBe('squad-novo');
  });

  it('409 (slug tomado ou arquivado) tenta o próximo slug', async () => {
    fetchMock
      .mockRejectedValueOnce(new ApiError(409, '{"detail":"squad \'squad-novo\' already exists","code":"slug_taken"}'))
      .mockRejectedValueOnce(new ApiError(409, '{"detail":"archived","code":"slug_archived"}'))
      .mockResolvedValueOnce({ slug: 'squad-novo-3', version: 1, status: 'draft', acao: 'criar_identidade' });

    expect(await criarSquadV3(proximo, corpoPara, 'tok')).toEqual({ ok: true, slug: 'squad-novo-3', versao: 1 });
    expect([0, 1, 2].map((n) => corpoDaChamada(n).corpo.slug)).toEqual([
      'squad-novo',
      'squad-novo-2',
      'squad-novo-3',
    ]);
  });

  it('desiste depois do teto de tentativas, dizendo quais slugs estão tomados', async () => {
    for (let i = 0; i < TENTATIVAS_DE_SLUG; i += 1) {
      fetchMock.mockRejectedValueOnce(new ApiError(409, '{"detail":"x","code":"slug_taken"}'));
    }

    const r = await criarSquadV3(proximo, corpoPara, 'tok');

    expect(fetchMock.mock.calls).toHaveLength(TENTATIVAS_DE_SLUG);
    expect(r.ok).toBe(false);
    expect('mensagem' in r ? r.mensagem : '').toContain(`squad-novo a squad-novo-${TENTATIVAS_DE_SLUG}`);
  });

  it('422 não tenta outro slug: devolve o detalhe do pydantic', async () => {
    fetchMock.mockRejectedValueOnce(
      new ApiError(422, '{"detail":[{"msg":"String should have at least 1 character"}]}'),
    );

    expect(await criarSquadV3(proximo, corpoPara, 'tok')).toEqual({
      ok: false,
      mensagem: 'O squad tem um campo inválido: String should have at least 1 character',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falha de rede vira mensagem, sem lançar', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    expect(await criarSquadV3(proximo, corpoPara, 'tok')).toEqual({
      ok: false,
      mensagem: 'Não foi possível salvar o squad. Verifique a conexão e tente de novo.',
    });
  });
});

describe('slugsDoAcervo', () => {
  it('lê os slugs da lista da v3 com o token', async () => {
    fetchMock.mockResolvedValueOnce([{ slug: 'squad-novo' }, { slug: 'squad-novo-2' }]);
    await expect(slugsDoAcervo('tok')).resolves.toEqual(['squad-novo', 'squad-novo-2']);
    expect(fetchMock).toHaveBeenCalledWith('/squad/v1/squads', { token: 'tok' });
  });

  it('erro na leitura não bloqueia a criação: devolve [] e o laço de 409 resolve', async () => {
    fetchMock.mockRejectedValueOnce(new ApiError(503, 'fora'));
    await expect(slugsDoAcervo('tok')).resolves.toEqual([]);
  });
});

describe('slugDoNome', () => {
  it.each([
    ['Comitê 2027', 'comite-2027'],
    ['  Lançar ou não?  ', 'lancar-ou-nao'],
    ['Squad_de Ação!!', 'squad-de-acao'],
    ['---', 'squad'],
  ])('%s → %s', (nome, slug) => {
    expect(slugDoNome(nome)).toBe(slug);
  });
});

describe('comOSlugDoBanco', () => {
  it('a receita PRÓPRIA acompanha o slug novo', () => {
    const r = comOSlugDoBanco(SQUAD, RECEITA, 'comite-2027');
    expect(r.squad.slug).toBe('comite-2027');
    expect(r.squad.recipeSlug).toBe('comite-2027-receita');
    expect(r.recipe.slug).toBe('comite-2027-receita');
  });

  it('um processo escolhido da lista (de outros squads) não muda de nome', () => {
    const template = { ...RECEITA, slug: 'comite-de-crise' };
    const r = comOSlugDoBanco({ ...SQUAD, recipeSlug: 'comite-de-crise' }, template, 'comite-2027');
    expect(r.squad.recipeSlug).toBe('comite-de-crise');
    expect(r.recipe).toBe(template);
  });
});

describe('persistirSquadNovo', () => {
  const COM_NOME: StudioSquad = {
    ...SQUAD,
    name: 'Comitê 2027',
    objectiveChain: { goal: '', decision: 'Lançar no 1º semestre?', truth: '' },
  };

  it('POST (nunca PUT) com o slug = nome e os dados informados; devolve o par renomeado', async () => {
    fetchMock
      .mockResolvedValueOnce([{ slug: 'outro' }]) // GET da lista do acervo
      .mockResolvedValueOnce({ slug: 'comite-2027', version: 1, status: 'draft', acao: 'criar_identidade' });

    const r = await persistirSquadNovo(COM_NOME, RECEITA, 'tok');

    expect(r).toMatchObject({ ok: true, versao: '1@criado' });
    if (!('squad' in r)) throw new Error('esperava gravar');
    expect(r.squad.slug).toBe('comite-2027');
    expect(r.recipe.slug).toBe('comite-2027-receita');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [caminho, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(caminho).toBe('/squad/v1/squads');
    expect(init.method).toBe('POST');
    const corpo = JSON.parse(init.body as string) as SquadCorpoV3;
    expect(corpo).toMatchObject({
      slug: 'comite-2027',
      name: 'Comitê 2027',
      objective_decision: 'Lançar no 1º semestre?',
    });
    expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === 'PUT')).toBe(false);
  });

  it('nome já tomado no acervo: vai com -2 de primeira; 409 tenta o seguinte', async () => {
    fetchMock
      .mockResolvedValueOnce([{ slug: 'comite-2027' }])
      .mockRejectedValueOnce(new ApiError(409, '{"code":"slug_archived"}'))
      .mockResolvedValueOnce({ slug: 'comite-2027-3', version: 1 });

    const r = await persistirSquadNovo(COM_NOME, RECEITA, 'tok');

    const slugs = fetchMock.mock.calls
      .slice(1)
      .map(([, i]) => (JSON.parse((i as RequestInit).body as string) as SquadCorpoV3).slug);
    expect(slugs).toEqual(['comite-2027-2', 'comite-2027-3']);
    expect(r).toMatchObject({ ok: true, squad: { slug: 'comite-2027-3' } });
  });

  it('falha devolve a mensagem, sem par', async () => {
    fetchMock.mockResolvedValueOnce([]).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const r = await persistirSquadNovo(COM_NOME, RECEITA, 'tok');
    expect(r.ok).toBe(false);
    expect(r).toHaveProperty('mensagem');
  });
});
