import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { exportResearchFullPDF, exportResearchSintesePDF } from './export-research-pdf';
import type { ResearchPDFContext } from './export-research-pdf';

/**
 * ARQUIVO NOVO AO LADO de `export-research-pdf.test.ts`, que cobre só
 * `buildPersonaCoreDataHtml`. Todo o resto do módulo — capa, objetivo, síntese,
 * dashboard com os 3 SVGs, respostas e rodapé — é função PRIVADA, alcançável
 * apenas pelas duas entradas exportadas. Este arquivo dirige as duas e inspeciona
 * o HTML que elas mandam para a janela de impressão.
 */

// `generateAvatar` monta um data-URI de SVG via dicebear; no PDF só interessa que
// a URL apareça no `src`. Trocar por um duplo mantém o teste rápido e determinístico.
vi.mock('@/lib/avatar', () => ({
  generateAvatar: ({ seed }: { seed: string }) => `avatar:${seed}`,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const { toast } = await import('sonner');

/** Janela falsa: guarda o HTML escrito e conta as chamadas de impressão. */
function fakeWindow() {
  const escrito: string[] = [];
  const print = vi.fn();
  const win = {
    document: { write: (h: string) => escrito.push(h), close: vi.fn() },
    print,
  };
  return { win, print, html: () => escrito.join('') };
}

const persona = (over: Record<string, unknown> = {}) => ({
  persona_id: 'p1', nome: 'Ana Souza',
  info: { genero: 'Feminino', idade: 34 },
  respostas: [
    { bloco: 'Rotina', pergunta: 'Como é seu dia?', resposta: 'Corrido.' },
    { bloco: 'Rotina', pergunta: 'E à noite?', resposta: 'Tranquilo.' },
    { bloco: 'Consumo', pergunta: 'O que compra?', resposta: 'Café.' },
  ],
  ...over,
});

const user = (over: Record<string, unknown> = {}) => ({
  id: 'u1', nome: 'Ana Souza', sexo: 'Feminino', idade: 34,
  profissao: 'Designer', escolaridade: 'Superior completo',
  ...over,
});

/** Contexto rico: aciona todos os blocos opcionais de uma vez. */
function contextoCompleto(over: Partial<ResearchPDFContext> = {}): ResearchPDFContext {
  return {
    data: {
      nome: 'Pesquisa de Marca',
      stats: { personas: 2, blocos: 2, perguntas: 3, respostas: 6 },
      blocos: [
        {
          titulo: 'Rotina', subtitulo: 'Dia a dia', texto: 'As respostas convergem.',
          citacoes: [{ persona_id: 'p1', texto: 'Meu dia é corrido' }],
        },
        {
          titulo: 'Consumo', subtitulo: 'Hábitos', texto: 'Café aparece sempre.',
          citacoes: [],
        },
      ],
      sintese_perguntas: [
        { bloco: 'Rotina', pergunta: 'Como é seu dia?', sintese: 'Corrido para todos.' },
      ],
      personas: [persona(), persona({ persona_id: 'p2', nome: 'Bruno Lima', info: { genero: 'Masculino', idade: 52 } })],
    },
    users: [user(), user({ id: 'u2', nome: 'Bruno Lima', sexo: 'Masculino', idade: 52, escolaridade: 'Pós-graduação' })],
    ...over,
  } as unknown as ResearchPDFContext;
}

/** Contexto mínimo: nenhum bloco opcional, listas vazias. */
function contextoMinimo(): ResearchPDFContext {
  return {
    data: {
      nome: 'Pesquisa Vazia',
      stats: { personas: 0, blocos: 0, perguntas: 0, respostas: 0 },
      blocos: [], sintese_perguntas: [], personas: [],
    },
    users: [],
  } as unknown as ResearchPDFContext;
}

let aberta: ReturnType<typeof fakeWindow>;
let openSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  aberta = fakeWindow();
  openSpy = vi.spyOn(window, 'open').mockReturnValue(aberta.win as unknown as Window);
});

afterEach(() => {
  openSpy.mockRestore();
  vi.useRealTimers();
});

describe('exportResearchFullPDF — documento completo', () => {
  it('abre uma janela nova e escreve um HTML completo', () => {
    exportResearchFullPDF(contextoCompleto());
    expect(openSpy).toHaveBeenCalledWith('', '_blank');
    const html = aberta.html();
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('<html lang="pt-BR">');
    expect(html).toContain('size: A4');
  });

  it('avisa que o download começou, nomeando o relatório', () => {
    exportResearchFullPDF(contextoCompleto());
    expect(toast.success).toHaveBeenCalledWith('Download iniciado', {
      description: 'Pesquisa de Marca — Relatório',
    });
  });

  it('o nome da revisão vence o nome da pesquisa no título', () => {
    exportResearchFullPDF(contextoCompleto({ reviewName: '  Onda 2  ' }));
    expect(aberta.html()).toContain('<title>Onda 2 — Relatório</title>');
  });

  it('nome de revisão só com espaços cai no nome da pesquisa', () => {
    exportResearchFullPDF(contextoCompleto({ reviewName: '   ' }));
    expect(aberta.html()).toContain('<title>Pesquisa de Marca — Relatório</title>');
  });

  it('traz as quatro estatísticas da capa', () => {
    const html = (exportResearchFullPDF(contextoCompleto()), aberta.html());
    expect(html).toContain('Personas');
    expect(html).toContain('Blocos');
    expect(html).toContain('Perguntas');
    expect(html).toContain('Respostas');
  });

  it('manda imprimir meio segundo depois de escrever', () => {
    vi.useFakeTimers();
    exportResearchFullPDF(contextoCompleto());
    expect(aberta.print).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(aberta.print).toHaveBeenCalledTimes(1);
  });

  it('escapa HTML vindo do conteúdo da pesquisa', () => {
    const ctx = contextoCompleto();
    ctx.data.nome = '<script>alert("x")</script>';
    exportResearchFullPDF(ctx);
    const html = aberta.html();
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>alert');
  });
});

describe('exportResearchFullPDF — síntese, citações e perguntas', () => {
  it('renderiza bloco com citação, avatar da persona e resumo por pergunta', () => {
    exportResearchFullPDF(contextoCompleto());
    const html = aberta.html();
    expect(html).toContain('Meu dia é corrido');
    expect(html).toContain('avatar:Ana Souza');
    expect(html).toContain('Resumo por pergunta');
    expect(html).toContain('Corrido para todos.');
  });

  it('bloco sem citação e sem pergunta não gera as seções correspondentes', () => {
    const ctx = contextoCompleto();
    ctx.data.blocos = [
      { titulo: 'Só texto', subtitulo: 'sub', texto: 'corpo', citacoes: [] },
    ] as never;
    ctx.data.sintese_perguntas = [] as never;
    exportResearchFullPDF(ctx);
    const html = aberta.html();
    expect(html).toContain('Só texto');
    expect(html).not.toContain('Resumo por pergunta');
  });

  it('citação de persona desconhecida sai sem avatar', () => {
    const ctx = contextoCompleto();
    ctx.data.blocos[0]!.citacoes = [{ persona_id: 'fantasma', texto: 'órfã' }] as never;
    exportResearchFullPDF(ctx);
    const html = aberta.html();
    expect(html).toContain('órfã');
    expect(html).not.toContain('avatar:fantasma');
  });

  it('com grupos, a síntese ganha um cartão por grupo e os selos na capa', () => {
    exportResearchFullPDF(contextoCompleto({
      groups: [{ id: 'g1', label: 'Grupo A' }, { id: 'g2', label: 'Grupo B' }],
      groupObjectives: [{ groupId: 'g1', objetivo: 'Entender a rotina', contextFileNames: ['brief.pdf'] }],
      template: 'Marca',
      objetivo: 'Objetivo geral',
      contextFileNames: ['geral.pdf'],
    }));
    const html = aberta.html();
    expect(html).toContain('Grupo A');
    expect(html).toContain('Grupo B');
    // O grupo com objetivo próprio usa o dele; o outro herda o geral.
    expect(html).toContain('Entender a rotina');
    expect(html).toContain('Objetivo geral');
    expect(html).toContain('brief.pdf');
    expect(html).toContain('geral.pdf');
  });
});

describe('exportResearchFullPDF — cartão de objetivo', () => {
  it('sem tema, objetivo e arquivos, o cartão não é emitido', () => {
    exportResearchFullPDF(contextoCompleto());
    expect(aberta.html()).not.toContain('>Objetivo<');
  });

  it('só o tema já emite o cartão', () => {
    exportResearchFullPDF(contextoCompleto({ template: 'Marca' }));
    const html = aberta.html();
    expect(html).toContain('Tema');
    expect(html).toContain('Marca');
  });

  it('objetivo só com espaços não conta', () => {
    exportResearchFullPDF(contextoCompleto({ objetivo: '   ' }));
    expect(aberta.html()).not.toContain('>Objetivo<');
  });

  it('lista de arquivos vazia não emite a seção de contexto', () => {
    exportResearchFullPDF(contextoCompleto({ template: 'Marca', contextFileNames: [] }));
    expect(aberta.html()).not.toContain('>Contexto<');
  });
});

describe('exportResearchFullPDF — dashboard e gráficos', () => {
  it('desenha os três gráficos e a nuvem de temas', () => {
    exportResearchFullPDF(contextoCompleto());
    const html = aberta.html();
    expect(html).toContain('Distribuição por gênero');
    expect(html).toContain('Faixa etária');
    expect(html).toContain('Escolaridade');
    expect(html).toContain('Temas abordados');
    expect(html).toContain('<svg');
    expect(html).toContain('1 citações extraídas de 2 personas');
  });

  it('distribui as personas pelas cinco faixas etárias', () => {
    exportResearchFullPDF(contextoCompleto({
      users: [
        user({ id: '1', idade: 20 }), user({ id: '2', idade: 30 }),
        user({ id: '3', idade: 40 }), user({ id: '4', idade: 50 }),
        user({ id: '5', idade: 70 }),
      ],
    } as Partial<ResearchPDFContext>));
    const html = aberta.html();
    for (const faixa of ['18–25', '26–35', '36–45', '46–55', '56+']) {
      expect(html).toContain(faixa);
    }
  });

  it('sem personas, os gráficos saem vazios sem quebrar', () => {
    exportResearchFullPDF(contextoMinimo());
    const html = aberta.html();
    expect(html).toContain('Dados da amostra');
    expect(html).toContain('0 citações extraídas de 0 personas');
  });
});

describe('exportResearchFullPDF — respostas individuais', () => {
  it('agrupa as respostas por bloco e conta quantas há em cada', () => {
    exportResearchFullPDF(contextoCompleto());
    const html = aberta.html();
    expect(html).toContain('Respostas individuais');
    expect(html).toContain('Como é seu dia?');
    expect(html).toContain('Corrido.');
    expect(html).toContain('Designer · 34 anos');
  });

  it('sem personas, mostra o estado vazio', () => {
    exportResearchFullPDF(contextoMinimo());
    expect(aberta.html()).toContain('Nenhuma resposta disponível.');
  });

  it('persona sem resposta nenhuma não vira cartão', () => {
    const ctx = contextoCompleto();
    ctx.data.personas = [persona({ respostas: [] })] as never;
    ctx.users = [user()] as never;
    exportResearchFullPDF(ctx);
    expect(aberta.html()).toContain('Nenhuma resposta disponível.');
  });

  it('o rodapé nomeia o documento', () => {
    exportResearchFullPDF(contextoCompleto({ reviewName: 'Onda 2' }));
    // ⚠️ O rodapé recebe `docTitle(ctx)` cru, sem o sufixo "— Relatório" que vai
    // no `<title>` e no toast. São dois textos diferentes de propósito.
    expect(aberta.html()).toContain('Relatório gerado automaticamente · Onda 2');
    expect(aberta.html()).toContain('<title>Onda 2 — Relatório</title>');
  });
});

describe('exportResearchSintesePDF', () => {
  it('usa as estatísticas próprias da síntese, com o total de citações', () => {
    exportResearchSintesePDF(contextoCompleto());
    const html = aberta.html();
    expect(html).toContain('Citações');
    expect(html).toContain('Síntese da pesquisa');
    expect(toast.success).toHaveBeenCalledWith('Download iniciado', {
      description: 'Pesquisa de Marca — Síntese',
    });
  });

  it('não inclui o dashboard nem as respostas individuais', () => {
    exportResearchSintesePDF(contextoCompleto());
    const html = aberta.html();
    expect(html).not.toContain('Dados da amostra');
    expect(html).not.toContain('Respostas individuais');
  });
});

describe('export — falhas', () => {
  it('pop-up bloqueado vira aviso específico, e nada é impresso', () => {
    openSpy.mockReturnValue(null);
    exportResearchFullPDF(contextoCompleto());
    expect(toast.error).toHaveBeenCalledWith('Nao foi possivel exportar', {
      description: 'O navegador bloqueou a janela de impressao. Habilite pop-ups para este site.',
    });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('qualquer outro erro vira o aviso genérico', () => {
    openSpy.mockImplementation(() => { throw new Error('falha qualquer'); });
    exportResearchSintesePDF(contextoCompleto());
    expect(toast.error).toHaveBeenCalledWith('Nao foi possivel exportar', {
      description: 'Ocorreu um erro ao gerar o arquivo. Tente novamente.',
    });
  });
});
