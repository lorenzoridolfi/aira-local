import { describe, it, expect } from 'vitest';
import { resolveMock } from './api-mocks';
import type { WorkspaceApiItem } from '@/features/workspaces/types';

function getWorkspaces(): WorkspaceApiItem[] {
  const res = resolveMock('/app/workspaces', 'GET');
  return (res!.data as { data: WorkspaceApiItem[] }).data;
}

describe('resolveMock', () => {
  it('GET /workspaces devolve o store com os campos do modelo C', () => {
    const list = getWorkspaces();
    const m1 = list.find((w) => w.id === 'mock-1');
    expect(m1).toBeDefined();
    expect(m1!.allClients).toBe(false);
  });

  it('GET /admin/customers devolve 6 clientes', () => {
    const res = resolveMock('/app/admin/customers', 'GET');
    // Os três de sempre, o Autocompara (até 05/10, Santander), cujo id é o do banco local,
    // e os dois clientes das demos de 08/10: a MJV e o Seguros.
    expect((res!.data as unknown[])).toHaveLength(6);
  });

  it('PUT /workspaces/:id persiste a associação (allClients)', () => {
    resolveMock('/app/workspaces/mock-1', 'PUT', { allClients: true, tenantIds: [] });
    const m1 = getWorkspaces().find((w) => w.id === 'mock-1');
    expect(m1!.allClients).toBe(true);
  });

  it('PUT /workspaces/:id persiste tenantIds específicos', () => {
    resolveMock('/app/workspaces/mock-5', 'PUT', { allClients: false, tenantIds: ['tenant-itau'] });
    const m5 = getWorkspaces().find((w) => w.id === 'mock-5');
    expect(m5!.tenantIds).toEqual(['tenant-itau']);
  });

  it('DELETE /workspaces/:id remove do store', () => {
    resolveMock('/app/workspaces/mock-3', 'DELETE');
    expect(getWorkspaces().find((w) => w.id === 'mock-3')).toBeUndefined();
  });

  it('endpoint não registrado devolve null (cai no fetch real)', () => {
    expect(resolveMock('/app/unknown', 'GET')).toBeNull();
  });
});

describe('resolveMock — audiência dos squads', () => {
  type Mapa = Record<string, { tenantIds: string[]; allClients: boolean; personalizar: boolean }>;
  const mapa = () => resolveMock('/squad/catalog/audience', 'GET')!.data as Mapa;

  it('associa e desassocia clientes, e o toggle sobrevive ao PUT da audiência', () => {
    resolveMock('/squad/catalog/squads/comite-crise/personalizar', 'PUT', { ligado: true });
    resolveMock('/squad/catalog/squads/comite-crise/audience', 'PUT', {
      tenantIds: ['tenant-itau', 'tenant-vibra'],
      allClients: false,
    });
    expect(mapa()['comite-crise']).toEqual({
      tenantIds: ['tenant-itau', 'tenant-vibra'],
      allClients: false,
      personalizar: true,
    });

    resolveMock('/squad/catalog/squads/comite-crise/audience', 'PUT', {
      tenantIds: ['tenant-vibra'],
      allClients: false,
    });
    expect(mapa()['comite-crise'].tenantIds).toEqual(['tenant-vibra']);
  });

  it('o GET devolve uma cópia, para o refetch redesenhar a tela', () => {
    expect(mapa()).not.toBe(mapa());
  });
});

describe('resolveMock — personalização do cliente', () => {
  type Camada = { diretrizes: { corpoMd: string } | null; documentos: { id: string; nome: string }[] };
  const ler = (squad: string) =>
    resolveMock(`/squad/clients/tenant-itau/layer?squad=${squad}`, 'GET')!.data as Camada;

  it('grava diretrizes e documentos na camada do par, sem vazar para outro squad', () => {
    resolveMock('/squad/clients/tenant-itau/layer/diretrizes?squad=comite', 'PUT', { corpoMd: 'Tom formal.' });
    resolveMock('/squad/clients/tenant-itau/layer/docs?squad=comite', 'POST', {
      nome: 'Glossário',
      corpoMd: 'Termos do banco.',
      origem: 'texto',
    });
    expect(ler('comite').diretrizes?.corpoMd).toBe('Tom formal.');
    expect(ler('comite').documentos.map((d) => d.nome)).toEqual(['Glossário']);
    expect(ler('outro').documentos).toEqual([]);

    const id = ler('comite').documentos[0].id;
    resolveMock(`/squad/clients/tenant-itau/layer/docs/${id}`, 'DELETE');
    expect(ler('comite').documentos).toEqual([]);
  });
});

describe('resolveMock — o contexto de Autocompara nasce preenchido (spec 2026-10-19 §10)', () => {
  const AUTO = 'b7a4c1e2-5d3f-4a6b-9c8d-2e1f0a9b8c7d';
  type Camada = { diretrizes: { corpoMd: string } | null; documentos: { nome: string }[] };
  type Resumo = { diretrizes: boolean; documentos: number; agentes: { slug: string; diretrizes: boolean }[] };

  it('as diretrizes gerais, dois documentos e a regra do CFO já estão lá', () => {
    const geral = resolveMock(`/squad/clients/${AUTO}/layer`, 'GET')!.data as Camada;
    expect(geral.diretrizes?.corpoMd).toMatch(/Autocompara/);
    expect(geral.documentos).toHaveLength(2);
    const cfo = resolveMock(`/squad/clients/${AUTO}/layer?agent=diretor-financeiro`, 'GET')!.data as Camada;
    expect(cfo.diretrizes?.corpoMd).not.toBe('');
    const resumo = resolveMock(`/squad/clients/${AUTO}/layer/resumo`, 'GET')!.data as Resumo;
    expect(resumo.diretrizes).toBe(true);
    expect(resumo.documentos).toBe(2);
    expect(resumo.agentes.find((a) => a.slug === 'diretor-financeiro')?.diretrizes).toBe(true);
  });

  it('outro cliente continua vazio', () => {
    const itau = resolveMock('/squad/clients/tenant-itau/layer', 'GET')!.data as Camada;
    expect(itau.diretrizes).toBeNull();
  });
});

describe('resolveMock — o acervo do cliente e o complemento (spec 2026-10-20 §4)', () => {
  const AUTO = 'b7a4c1e2-5d3f-4a6b-9c8d-2e1f0a9b8c7d';
  const SEMEADO = 'bonus-e-vigencia-auto/central-de-bonus-e-ci.md';
  type Documento = { ref: string; complemento: boolean; leitores: { slug: string }[] };
  type Detalhe = { markdown: string | null; complemento: { corpoMd: string } | null; blocoDoAgente: string };
  const acervo = () =>
    (resolveMock(`/squad/clients/${AUTO}/layer/acervo`, 'GET')!.data as { documentos: Documento[] }).documentos;
  const detalhe = (ref: string) =>
    resolveMock(`/squad/clients/${AUTO}/layer/acervo/${ref}`, 'GET')!.data as Detalhe;

  it('lista o que os squads de Autocompara leem, com quem lê e o complemento semeado', () => {
    const docs = acervo();
    const semeado = docs.find((d) => d.ref === SEMEADO)!;
    expect(semeado.complemento).toBe(true);
    expect(semeado.leitores.map((l) => l.slug)).toContain('especialista-em-subscricao-auto');
    expect(docs.some((d) => d.ref.startsWith('setor-financeiro/'))).toBe(true);
  });

  it('o detalhe traz o texto do acervo, o complemento e o bloco do agente', () => {
    const d = detalhe(SEMEADO);
    expect(d.markdown).toBeTruthy();
    /* Como a rota real (`_strip_noise`): o comentário de curadoria não chega à tela. */
    expect(d.markdown).not.toMatch(/<!--/);
    expect(d.complemento?.corpoMd).toMatch(/Autocompara/);
    expect(d.blocoDoAgente).toMatch(/Complemento do cliente desta sessão/);
  });

  it('grava e apaga o complemento de outro documento', () => {
    const ref = 'setor-financeiro/comportamento-pme.md';
    resolveMock(`/squad/clients/${AUTO}/layer/acervo/${ref}/complemento`, 'PUT', { corpoMd: 'Em Autocompara, PME é 4%.' });
    expect(acervo().find((d) => d.ref === ref)?.complemento).toBe(true);
    expect(detalhe(ref).complemento?.corpoMd).toBe('Em Autocompara, PME é 4%.');
    resolveMock(`/squad/clients/${AUTO}/layer/acervo/${ref}/complemento`, 'DELETE');
    expect(acervo().find((d) => d.ref === ref)?.complemento).toBe(false);
    expect(detalhe(ref).complemento).toBeNull();
  });

  it('o preview do agente lista o complemento que chega a ele', () => {
    const p = resolveMock(
      `/squad/clients/${AUTO}/layer/preview?agent=especialista-em-subscricao-auto`, 'GET',
    )!.data as { catalogo: { ref: string; purpose: string }[] };
    expect(p.catalogo.find((c) => c.ref === SEMEADO)?.purpose).toMatch(/\(com complemento do cliente desta sessão\)$/);
  });
});

describe('resolveMock — os dossiês do cliente (spec 2026-10-20 §10.1)', () => {
  const AUTO = 'b7a4c1e2-5d3f-4a6b-9c8d-2e1f0a9b8c7d';
  type Dossie = { id: string; nome: string };
  type Camada = { dossies: Dossie[]; documentos: { id: string; nome: string; dossie: string | null }[] };
  const ler = (tenant: string) => resolveMock(`/squad/clients/${tenant}/layer`, 'GET')!.data as Camada;

  it('Autocompara nasce com os documentos dentro de um dossiê', () => {
    const camada = ler(AUTO);
    expect(camada.dossies.map((d) => d.nome)).toEqual(['Operação de emissão']);
    expect(camada.documentos.every((d) => d.dossie === camada.dossies[0].id)).toBe(true);
  });

  it('cria, renomeia e exclui dossiê; o documento nasce nele, e excluir leva os documentos junto', () => {
    const criado = resolveMock('/squad/clients/tenant-bradesco/layer/dossies', 'POST', { nome: 'Atas' })!.data as Dossie;
    expect(ler('tenant-bradesco').dossies).toEqual([expect.objectContaining({ id: criado.id, nome: 'Atas' })]);

    resolveMock('/squad/clients/tenant-bradesco/layer/docs', 'POST', {
      nome: 'Ata de outubro',
      corpoMd: '',
      origem: 'texto',
      dossie: criado.id,
    });
    resolveMock('/squad/clients/tenant-bradesco/layer/docs/link', 'POST', { url: 'https://x.com', dossie: criado.id });
    expect(ler('tenant-bradesco').documentos.map((d) => d.dossie)).toEqual([criado.id, criado.id]);

    resolveMock(`/squad/clients/tenant-bradesco/layer/dossies/${criado.id}`, 'PUT', { nome: 'Atas do comitê' });
    expect(ler('tenant-bradesco').dossies[0].nome).toBe('Atas do comitê');

    resolveMock(`/squad/clients/tenant-bradesco/layer/dossies/${criado.id}`, 'DELETE');
    expect(ler('tenant-bradesco')).toMatchObject({ dossies: [], documentos: [] });
  });

  it('o catálogo do preview cita o documento sob a pasta do dossiê', () => {
    const preview = resolveMock(`/squad/clients/${AUTO}/layer/preview`, 'GET')!.data as {
      catalogo: { ref: string }[];
    };
    expect(preview.catalogo.map((c) => c.ref)).toContain('cliente/operacao-de-emissao/glossario-da-cotacao.md');
  });
});
