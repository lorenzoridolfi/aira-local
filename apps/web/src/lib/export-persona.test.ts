import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";
import type { PersonaProfile, EntrevistaResultado } from "@/features/users/types";
import type { PersonaGroup } from "@/features/synthetic-users/types";

/* O avatar real é um data-URI SVG gigante do DiceBear: irrelevante para o
 * contrato de montagem do HTML e tornaria o golden master ilegível. O mock
 * mantém os argumentos visíveis na saída, então uma troca acidental de
 * `seed`/`sexo`/`idade` continua quebrando o snapshot. */
vi.mock("@/lib/avatar", () => ({
  generateAvatar: ({ seed, sexo, idade }: { seed: string; sexo: string; idade: number }) =>
    `avatar(${seed}|${sexo}|${idade})`,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

import { toast } from "sonner";
import {
  exportPDF,
  exportGroupPDF,
  demografiaSectionHtml,
  firmograficosSectionHtml,
} from "./export-persona";

const base = { nome: "Fulana", idade: 34, sexo: "Feminino", filhos: 0 } as unknown as PersonaProfile;

describe("export-persona — atributos customizados no PDF", () => {
  it("demografiaSectionHtml inclui atributos demográficos custom após os fixos", () => {
    const user = {
      ...base,
      atributosDemograficos: [{ nome: "Estado civil personalizado", valor: "Casado" }],
    } as unknown as PersonaProfile;
    const html = demografiaSectionHtml(user);
    expect(html).toContain("Estado civil personalizado");
    expect(html).toContain("Casado");
  });

  it("demografiaSectionHtml sem custom renderiza só os campos fixos", () => {
    const html = demografiaSectionHtml(base);
    expect(html).not.toContain("Estado civil personalizado");
    expect(html).toContain("Demografia");
  });

  it("firmograficosSectionHtml renderiza custom mesmo sem b2b fixo", () => {
    const user = {
      ...base,
      atributosFirmograficos: [{ nome: "Faturamento anual", valor: "R$ 10-50M" }],
    } as unknown as PersonaProfile;
    const html = firmograficosSectionHtml(user);
    expect(html).toContain("Faturamento anual");
    expect(html).toContain("R$ 10-50M"); // valor preservado exatamente
  });

  it("firmograficosSectionHtml vazio quando não há b2b nem custom", () => {
    expect(firmograficosSectionHtml(base)).toBe("");
  });
});

/* ══ Golden master do documento gerado ═══════════════════════════════════
 * `exportPDFInternal` e `personaBlockHtml` são privadas; o observável é o
 * HTML escrito na janela de impressão. Os snapshots abaixo foram fixados
 * contra o código original e são o CONTRATO: qualquer diferença após
 * refatoração é mudança de comportamento, não snapshot desatualizado. */

interface FakePrintWindow {
  document: { write(html: string): void; close(): void };
  print(): void;
}

describe("export-persona — documento gerado", () => {
  let escrito: string[];
  let printMock: Mock<() => void>;
  let openMock: Mock<() => FakePrintWindow | null>;
  let originalOpen: typeof window.open;

  function janelaFake(): FakePrintWindow {
    return {
      document: {
        write: (html: string) => {
          escrito.push(html);
        },
        close: () => {},
      },
      print: printMock,
    };
  }

  /** HTML único escrito na janela de impressão. */
  function htmlGerado(): string {
    expect(escrito).toHaveLength(1);
    return escrito[0];
  }

  beforeEach(() => {
    escrito = [];
    printMock = vi.fn<() => void>();
    openMock = vi.fn<() => FakePrintWindow | null>(() => janelaFake());
    originalOpen = window.open;
    Object.defineProperty(window, "open", { value: openMock, writable: true, configurable: true });
    // O cabeçalho imprime data/hora correntes — congelar é o que torna o
    // golden master estável. Data local (não UTC) para não depender do TZ.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 15, 9, 5, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(window, "open", { value: originalOpen, writable: true, configurable: true });
    vi.clearAllMocks();
  });

  /* ── Fixtures ──────────────────────────────────────────
   * `personaCompleta` liga TODOS os blocos opcionais (é onde moram os ifs
   * que geram a complexidade); `personaMinima` desliga todos. Valores com
   * `&`, `<`, `>` e `"` travam também o escape de HTML. */

  function personaCompleta(): PersonaProfile {
    return {
      id: "p1",
      nome: "Ana <Silva>",
      idade: 34,
      sexo: "Feminino",
      classe: "B2",
      escolaridade: "Superior",
      estadoCivil: "Casada",
      filhos: 2,
      profissao: "Gerente & Coach",
      cidade: "Recife",
      resumo: 'Resumo "curto" & direto.',
      fraseAxioma: "Menos pressa & mais rumo",
      bairro: "Boa Viagem",
      cargo: "Gerente de TI",
      rendaFamiliar: "R$ 12.000",
      idadeFilhos: "5 e 9",
      atributosComportamentais: [
        { nome: "Uso de app", valor: "Diário" },
        // Itens sem nome ou sem valor são descartados pelo filtro de produção.
        { nome: "   ", valor: "ignorado" },
        { nome: "Sem valor", valor: "   " },
      ],
      atributosDemograficos: [{ nome: "Região", valor: "Nordeste" }],
      atributosFirmograficos: [{ nome: "Porte", valor: "500+" }],
      narrativa: {
        resumo: "Cresceu no interior.",
        expressaoComunicacao: "Fala rápido.",
        detalhesHumanizadores: "Coleciona canecas.",
      },
      personalidade: {
        // agreeableness 0 trava o `(val || 0)`; 0.234 trava o arredondamento.
        ocean: {
          openness: 0.8,
          conscientiousness: 0.65,
          extraversion: 0.5,
          agreeableness: 0,
          neuroticism: 0.234,
        },
        tomBase: "Direto",
        estiloDecisao: "Analítico",
        toleranciaRisco: "Média",
        racionalidade: "Alta",
        comunicacao: ["WhatsApp", "E-mail"],
        valoresSchwartz: ["Segurança"],
      },
      axiomas: {
        visaoMundo: "Vale o esforço",
        valoresCentrais: ["Família"],
        antiValores: ["Desperdício"],
        principiosEticos: ["Transparência"],
        prioridadesVida: ["Saúde"],
      },
      conhecimento: {
        pontos: ["Excel"],
        expertTopics: ["Gestão"],
        intermediateTopics: ["Dados"],
        ignorantTopics: ["Blockchain"],
        velocidadeAprendizado: "Rápida",
        conscienciaMarca: "Alta",
      },
      consumo: { resumo: "Compra online." },
      comportamento: {
        resumo: "Rotina corrida.",
        ganhos: ["Tempo"],
        dores: ["Fila"],
        necessidades: ["Praticidade"],
      },
      psicologia: {
        tensaoCentral: "Carreira x família",
        vulnerabilidadesMedos: "Medo de errar",
        objetivosMotivacoes: "Crescer",
      },
      b2b: {
        caracteristicasEmpresa: "Média empresa",
        responsabilidadesProfissionais: "Time de 8",
        processoDecisao: "Comitê",
        exposicaoRisco: "Média",
        ambicaoEvolucao: "Diretoria",
      },
    };
  }

  function personaMinima(): PersonaProfile {
    return {
      id: "p2",
      nome: "Bruno Lima",
      idade: 61,
      sexo: "Masculino",
      classe: "",
      escolaridade: "",
      estadoCivil: "",
      filhos: 0,
      profissao: "Aposentado",
      cidade: "Curitiba",
      resumo: "Sem extras.",
      bairro: "",
      cargo: "",
      rendaFamiliar: "",
      idadeFilhos: "",
      narrativa: {},
      personalidade: {
        ocean: { openness: 0, conscientiousness: 0, extraversion: 0, agreeableness: 0, neuroticism: 0 },
      },
      axiomas: {},
      conhecimento: { pontos: [] },
    };
  }

  /** Persona como o backend às vezes entrega de fato: blocos que o tipo
   *  declara obrigatórios chegam AUSENTES em runtime — é por isso que a
   *  produção usa `user.narrativa?.` e `if (user.conhecimento)`. O cast
   *  descreve esse shape real. */
  function personaSemBlocos(): PersonaProfile {
    const { narrativa: _n, personalidade: _p, axiomas: _a, conhecimento: _c, ...rest } = personaMinima();
    return rest as PersonaProfile;
  }

  type Respostas = EntrevistaResultado["personas"][number]["respostas"];

  function entrevistaCom(respostas: Respostas, nome = "Ana Souza"): EntrevistaResultado {
    return {
      nome: "Pesquisa X",
      stats: { personas: 1, blocos: 2, perguntas: 3, respostas: respostas.length },
      blocos: [],
      sintese: {},
      sintese_perguntas: [],
      personas: [
        {
          persona_id: "p1",
          nome,
          info: { genero: "Feminino", idade: 34, ocupacao: "Gerente", cidade: "Recife" },
          respostas,
        },
      ],
    };
  }

  function grupo(): PersonaGroup {
    return { id: "g1", label: 'Grupo "A" & B', description: "desc" };
  }

  /* ── exportPDF (persona única) ──────────────────────── */

  describe("exportPDF", () => {
    it("monta o documento completo, com entrevista e todos os blocos", () => {
      exportPDF(
        personaCompleta(),
        entrevistaCom([
          { bloco: "Bloco A", pergunta: "P1?", resposta: "R1" },
          { bloco: "Bloco A", pergunta: "P2?", resposta: "R2" },
          { bloco: "Bloco B & C", pergunta: "P3?", resposta: "R3" },
        ]),
      );

      expect(htmlGerado()).toMatchInlineSnapshot(`
        "<!DOCTYPE html>
        <html lang="pt-BR">
        <head>
          <meta charset="utf-8" />
          <title>Ana &lt;Silva&gt; — Perfil</title>
          <style>
            * { margin: 0; padding: 0; box-sizing: border-box; }
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif; color: #18181b; padding: 48px 56px; max-width: 800px; margin: 0 auto; line-height: 1.5; }
            @media print {
              body { padding: 20px; }
              @page { margin: 18mm 14mm; size: A4; }
            }
          </style>
        </head>
        <body>
          <div style="text-align:center;font-size:11px;color:#a1a1aa;margin-bottom:12px;">15/01/2026 · 09:05</div>

          <div style="display:flex;align-items:center;gap:16px;margin-bottom:16px;">
            <img src="avatar(Ana <Silva>|Feminino|34)" width="56" height="56" style="border-radius:50%;border:2px solid #e4e4e7;" />
            <div>
              <div style="font-size:20px;font-weight:700;color:#18181b;">Ana &lt;Silva&gt;</div>
              <div style="font-size:13px;color:#71717a;">Gerente &amp; Coach · 34 anos</div>
              <div style="font-size:12px;color:#a1a1aa;font-style:italic;margin-top:3px;">"Menos pressa &amp; mais rumo"</div>
            </div>
          </div>

          <p style="font-size:13px;color:#52525b;line-height:1.65;margin-bottom:8px;">Resumo &quot;curto&quot; &amp; direto.</p>

          
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Respostas da Entrevista</div>
              <div style="margin-top:14px;"><p style="font-size:11px;font-weight:600;color:#7c3aed;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:8px;">Bloco A</p><div style="background:#fafafa;border-radius:8px;padding:12px 16px;margin-bottom:8px;">
                    <p style="font-size:11px;color:#a1a1aa;font-style:italic;margin-bottom:4px;">P1?</p>
                    <p style="font-size:13px;color:#27272a;line-height:1.55;">R1</p>
                  </div><div style="background:#fafafa;border-radius:8px;padding:12px 16px;margin-bottom:8px;">
                    <p style="font-size:11px;color:#a1a1aa;font-style:italic;margin-bottom:4px;">P2?</p>
                    <p style="font-size:13px;color:#27272a;line-height:1.55;">R2</p>
                  </div></div><div style="margin-top:14px;"><p style="font-size:11px;font-weight:600;color:#7c3aed;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:8px;">Bloco B &amp; C</p><div style="background:#fafafa;border-radius:8px;padding:12px 16px;margin-bottom:8px;">
                    <p style="font-size:11px;color:#a1a1aa;font-style:italic;margin-bottom:4px;">P3?</p>
                    <p style="font-size:13px;color:#27272a;line-height:1.55;">R3</p>
                  </div></div>
            </div>
          
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Comportamental</div>
              <table style="border-collapse:collapse;width:100%;"><tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Uso de app</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Diário</td></tr></table>
            </div>
          
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Demografia</div>
              
            <table style="border-collapse:collapse;width:100%;">
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Idade</td><td style="font-size:13px;color:#27272a;padding:4px 0;">34 anos</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Gênero</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Feminino</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Cidade</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Recife</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Bairro</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Boa Viagem</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Ocupação</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Gerente &amp; Coach</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Cargo</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Gerente de TI</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Educação</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Superior</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Renda Familiar</td><td style="font-size:13px;color:#27272a;padding:4px 0;">R$ 12.000</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Classe Social</td><td style="font-size:13px;color:#27272a;padding:4px 0;">B2</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Estado Civil</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Casada</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Filhos</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Sim (2)</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Idade dos Filhos</td><td style="font-size:13px;color:#27272a;padding:4px 0;">5 e 9</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Região</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Nordeste</td></tr>
            </table>
            </div>
          
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Firmográfico</div>
              <table style="border-collapse:collapse;width:100%;">
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Características da Empresa</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Média empresa</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Responsabilidades Profissionais</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Time de 8</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Processo de Decisão</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Comitê</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Exposição a Risco</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Média</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Ambição e Evolução</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Diretoria</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Porte</td><td style="font-size:13px;color:#27272a;padding:4px 0;">500+</td></tr>
            </table>
            </div>
          
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Narrativa</div>
              <p style="font-size:13px;color:#27272a;line-height:1.65;">Cresceu no interior.</p><div style="margin-top:10px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Expressão e Comunicação</p><p style="font-size:13px;color:#27272a;line-height:1.55;">Fala rápido.</p></div><div style="margin-top:10px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Detalhes Humanizadores</p><p style="font-size:13px;color:#27272a;line-height:1.55;">Coleciona canecas.</p></div>
            </div>
          
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Personalidade (OCEAN)</div>
              <div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Abertura</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:80%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">80%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Conscienciosidade</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:65%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">65%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Extroversão</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:50%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">50%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Amabilidade</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:0%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">0%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Neuroticismo</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:23%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">23%</span>
              </div><table style="border-collapse:collapse;width:100%;margin-top:10px;">
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Tom Base</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Direto</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Estilo de Decisão</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Analítico</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Tolerância a Risco</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Média</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Racionalidade</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Alta</td></tr>
            </table><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Comunicação</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">WhatsApp</span><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">E-mail</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Valores de Schwartz</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Segurança</span></div></div>
            </div>
          
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Axiomas e Valores</div>
              <div style="background:#f5f3ff;border-radius:8px;padding:14px;margin-bottom:12px;">
                <p style="font-size:10px;font-weight:600;color:#7c3aed;margin-bottom:4px;">Visão de Mundo</p>
                <p style="font-size:13px;color:#27272a;font-style:italic;line-height:1.55;">"Vale o esforço"</p>
              </div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Valores Centrais</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Família</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Anti-valores</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Desperdício</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Princípios Éticos</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Transparência</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Prioridades de Vida</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Saúde</span></div></div>
            </div>
          
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Conhecimento de Domínio</div>
              <div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Pontos de Conhecimento</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Excel</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Tópicos Especialista</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Gestão</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Conhecimento Intermediário</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Dados</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Desconhece</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Blockchain</span></div></div><table style="border-collapse:collapse;width:100%;margin-top:10px;">
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Velocidade de Aprendizado</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Rápida</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Consciência de Marca</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Alta</td></tr>
            </table>
            </div>
          
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Consumo</div>
              <p style="font-size:13px;color:#27272a;line-height:1.65;">Compra online.</p>
            </div>
          
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Comportamento</div>
              <p style="font-size:13px;color:#27272a;line-height:1.65;">Rotina corrida.</p><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Ganhos</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Tempo</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Dores</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Fila</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Necessidades</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Praticidade</span></div></div>
            </div>
          
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Psicologia</div>
              <p style="font-size:13px;color:#27272a;line-height:1.65;margin-bottom:8px;"><strong>Tensão Central:</strong> Carreira x família</p><p style="font-size:13px;color:#27272a;line-height:1.65;margin-bottom:8px;"><strong>Vulnerabilidades e Medos:</strong> Medo de errar</p><p style="font-size:13px;color:#27272a;line-height:1.65;"><strong>Objetivos e Motivações:</strong> Crescer</p>
            </div>

          <div style="margin-top:32px;padding-top:14px;border-top:1px solid #e4e4e7;font-size:10px;color:#a1a1aa;text-align:center;">
            Gerado por Flint
          </div>
        </body>
        </html>"
      `);
    });

    it("monta o documento mínimo, sem nenhum bloco opcional", () => {
      exportPDF(personaMinima());

      expect(htmlGerado()).toMatchInlineSnapshot(`
        "<!DOCTYPE html>
        <html lang="pt-BR">
        <head>
          <meta charset="utf-8" />
          <title>Bruno Lima — Perfil</title>
          <style>
            * { margin: 0; padding: 0; box-sizing: border-box; }
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif; color: #18181b; padding: 48px 56px; max-width: 800px; margin: 0 auto; line-height: 1.5; }
            @media print {
              body { padding: 20px; }
              @page { margin: 18mm 14mm; size: A4; }
            }
          </style>
        </head>
        <body>
          <div style="text-align:center;font-size:11px;color:#a1a1aa;margin-bottom:12px;">15/01/2026 · 09:05</div>

          <div style="display:flex;align-items:center;gap:16px;margin-bottom:16px;">
            <img src="avatar(Bruno Lima|Masculino|61)" width="56" height="56" style="border-radius:50%;border:2px solid #e4e4e7;" />
            <div>
              <div style="font-size:20px;font-weight:700;color:#18181b;">Bruno Lima</div>
              <div style="font-size:13px;color:#71717a;">Aposentado · 61 anos</div>
              
            </div>
          </div>

          <p style="font-size:13px;color:#52525b;line-height:1.65;margin-bottom:8px;">Sem extras.</p>

          
          
          
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Demografia</div>
              
            <table style="border-collapse:collapse;width:100%;">
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Idade</td><td style="font-size:13px;color:#27272a;padding:4px 0;">61 anos</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Gênero</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Masculino</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Cidade</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Curitiba</td></tr>
              
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Ocupação</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Aposentado</td></tr>
              
              
              
              
              
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Filhos</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Não</td></tr>
              
              
            </table>
            </div>
          
          
          
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Personalidade (OCEAN)</div>
              <div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Abertura</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:0%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">0%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Conscienciosidade</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:0%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">0%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Extroversão</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:0%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">0%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Amabilidade</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:0%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">0%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Neuroticismo</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:0%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">0%</span>
              </div><table style="border-collapse:collapse;width:100%;margin-top:10px;">
              
              
              
              
            </table>
            </div>
          
          
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Conhecimento de Domínio</div>
              <table style="border-collapse:collapse;width:100%;margin-top:10px;">
              
              
            </table>
            </div>
          
          
          

          <div style="margin-top:32px;padding-top:14px;border-top:1px solid #e4e4e7;font-size:10px;color:#a1a1aa;text-align:center;">
            Gerado por Flint
          </div>
        </body>
        </html>"
      `);
    });

    it("tolera persona sem os blocos que o tipo declara obrigatórios", () => {
      exportPDF(personaSemBlocos());

      const html = htmlGerado();
      expect(html).not.toContain("Personalidade (OCEAN)");
      expect(html).not.toContain("Conhecimento de Domínio");
      expect(html).not.toContain("Narrativa");
      expect(html).not.toContain("Axiomas e Valores");
    });

    /* O PDF individual renderia OITO seções enquanto o de grupo renderia DEZ:
     * `exportPDFInternal` não declarava nem interpolava `comportamentoSectionHtml`
     * e `psicologiaSectionHtml`, embora ambos já existissem e já fossem usados por
     * `personaBlockHtml`. A persona baixada avulsa perdia justamente os blocos que
     * o modal destaca no topo. */
    it("traz Comportamento e Psicologia, como o PDF de grupo", () => {
      exportPDF(personaCompleta());

      const html = htmlGerado();
      expect(html).toContain("Comportamento");
      expect(html).toContain("Rotina corrida.");
      expect(html).toContain("Ganhos");
      expect(html).toContain("Tempo");
      expect(html).toContain("Dores");
      expect(html).toContain("Fila");
      expect(html).toContain("Necessidades");
      expect(html).toContain("Praticidade");
      expect(html).toContain("Psicologia");
      expect(html).toContain("Tensão Central");
      expect(html).toContain("Carreira x família");
      expect(html).toContain("Objetivos e Motivações");
      expect(html).toContain("Crescer");
    });

    it("omite Comportamento e Psicologia quando a persona não os tem", () => {
      exportPDF(personaMinima());

      const html = htmlGerado();
      expect(html).not.toContain("Comportamento");
      expect(html).not.toContain("Psicologia");
    });

    it("exibe a frase de axioma no cabeçalho quando existe", () => {
      exportPDF(personaCompleta());

      expect(htmlGerado()).toContain("Menos pressa &amp; mais rumo");
    });

    /* A ausência da frase é provada pelo golden master do "documento mínimo":
     * `personaMinima` não tem `fraseAxioma` e o snapshot dela não muda. */

    /* O gate antigo era `if (!c?.resumo) return ""`, então um `comportamento`
     * sem resumo levava embora ganhos, dores e necessidades preenchidos — no
     * individual e no grupo. O modal gateia pelas listas, não pelo resumo. */
    it("renderiza ganhos, dores e necessidades mesmo sem resumo comportamental", () => {
      exportPDF({
        ...personaMinima(),
        comportamento: { resumo: "", ganhos: ["Tempo"], dores: ["Fila"], necessidades: ["Praticidade"] },
      });

      const html = htmlGerado();
      expect(html).toContain("Comportamento");
      expect(html).toContain("Tempo");
      expect(html).toContain("Fila");
      expect(html).toContain("Praticidade");
    });

    it("omite Comportamento quando o objeto existe mas está todo vazio", () => {
      exportPDF({
        ...personaMinima(),
        comportamento: { resumo: "", ganhos: [], dores: [], necessidades: [] },
      });

      expect(htmlGerado()).not.toContain("Comportamento");
    });

    it("ignora a entrevista quando nenhuma persona casa pelo primeiro nome", () => {
      exportPDF(
        personaCompleta(),
        entrevistaCom([{ bloco: "Bloco A", pergunta: "P1?", resposta: "R1" }], "Carla Souza"),
      );

      expect(htmlGerado()).not.toContain("Respostas da Entrevista");
    });

    it("ignora a entrevista quando a persona casa mas não tem respostas", () => {
      exportPDF(personaCompleta(), entrevistaCom([]));

      expect(htmlGerado()).not.toContain("Respostas da Entrevista");
    });

    it("dispara print após 500ms e avisa sucesso", () => {
      exportPDF(personaMinima());

      expect(printMock).not.toHaveBeenCalled();
      vi.advanceTimersByTime(500);
      expect(printMock).toHaveBeenCalledTimes(1);
      expect(toast.success).toHaveBeenCalledWith("Download iniciado", {
        description: "Bruno Lima — Perfil",
      });
    });

    it("avisa pop-up bloqueado quando window.open devolve null", () => {
      openMock.mockReturnValue(null);

      exportPDF(personaMinima());

      expect(toast.error).toHaveBeenCalledWith("Nao foi possivel exportar", {
        description: "O navegador bloqueou a janela de impressao. Habilite pop-ups para este site.",
      });
      expect(toast.success).not.toHaveBeenCalled();
    });

    it("avisa erro genérico quando a abertura falha por outro motivo", () => {
      openMock.mockImplementation(() => {
        throw new Error("boom");
      });

      exportPDF(personaMinima());

      expect(toast.error).toHaveBeenCalledWith("Nao foi possivel exportar", {
        description: "Ocorreu um erro ao gerar o arquivo. Tente novamente.",
      });
    });
  });

  /* ── exportGroupPDF (multi-persona) ─────────────────── */

  describe("exportGroupPDF", () => {
    it("monta o documento do grupo com persona completa e persona mínima", () => {
      exportGroupPDF(grupo(), [personaCompleta(), personaMinima()]);

      expect(htmlGerado()).toMatchInlineSnapshot(`
        "<!DOCTYPE html>
        <html lang="pt-BR">
        <head>
          <meta charset="utf-8" />
          <title>Grupo &quot;A&quot; &amp; B — Grupo</title>
          <style>
            * { margin: 0; padding: 0; box-sizing: border-box; }
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif; color: #18181b; padding: 48px 56px; max-width: 800px; margin: 0 auto; line-height: 1.5; }
            @media print {
              body { padding: 20px; }
              @page { margin: 18mm 14mm; size: A4; }
            }
          </style>
        </head>
        <body>
          <div style="text-align:center;margin-bottom:24px;">
            <div style="font-size:11px;color:#a1a1aa;margin-bottom:8px;">15/01/2026 · 09:05</div>
            <div style="font-size:22px;font-weight:700;color:#18181b;">Grupo &quot;A&quot; &amp; B</div>
            <div style="font-size:13px;color:#71717a;margin-top:4px;">2 personas</div>
          </div>

          
            <div style="display:flex;align-items:center;gap:16px;margin-bottom:16px;">
              <img src="avatar(Ana <Silva>|Feminino|34)" width="56" height="56" style="border-radius:50%;border:2px solid #e4e4e7;" />
              <div>
                <div style="font-size:20px;font-weight:700;color:#18181b;">Ana &lt;Silva&gt;</div>
                <div style="font-size:13px;color:#71717a;">Gerente &amp; Coach · 34 anos</div>
              </div>
            </div>
            <p style="font-size:13px;color:#52525b;line-height:1.65;margin-bottom:8px;">Resumo &quot;curto&quot; &amp; direto.</p>
            
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Comportamental</div>
              <table style="border-collapse:collapse;width:100%;"><tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Uso de app</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Diário</td></tr></table>
            </div>
            
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Demografia</div>
              
            <table style="border-collapse:collapse;width:100%;">
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Idade</td><td style="font-size:13px;color:#27272a;padding:4px 0;">34 anos</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Gênero</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Feminino</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Cidade</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Recife</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Bairro</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Boa Viagem</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Ocupação</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Gerente &amp; Coach</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Cargo</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Gerente de TI</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Educação</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Superior</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Renda Familiar</td><td style="font-size:13px;color:#27272a;padding:4px 0;">R$ 12.000</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Classe Social</td><td style="font-size:13px;color:#27272a;padding:4px 0;">B2</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Estado Civil</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Casada</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Filhos</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Sim (2)</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Idade dos Filhos</td><td style="font-size:13px;color:#27272a;padding:4px 0;">5 e 9</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Região</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Nordeste</td></tr>
            </table>
            </div>
            
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Firmográfico</div>
              <table style="border-collapse:collapse;width:100%;">
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Características da Empresa</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Média empresa</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Responsabilidades Profissionais</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Time de 8</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Processo de Decisão</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Comitê</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Exposição a Risco</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Média</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Ambição e Evolução</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Diretoria</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Porte</td><td style="font-size:13px;color:#27272a;padding:4px 0;">500+</td></tr>
            </table>
            </div>
            
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Narrativa</div>
              <p style="font-size:13px;color:#27272a;line-height:1.65;">Cresceu no interior.</p><div style="margin-top:10px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Expressão e Comunicação</p><p style="font-size:13px;color:#27272a;line-height:1.55;">Fala rápido.</p></div><div style="margin-top:10px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Detalhes Humanizadores</p><p style="font-size:13px;color:#27272a;line-height:1.55;">Coleciona canecas.</p></div>
            </div>
            
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Personalidade (OCEAN)</div>
              <div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Abertura</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:80%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">80%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Conscienciosidade</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:65%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">65%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Extroversão</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:50%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">50%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Amabilidade</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:0%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">0%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Neuroticismo</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:23%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">23%</span>
              </div><table style="border-collapse:collapse;width:100%;margin-top:10px;">
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Tom Base</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Direto</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Estilo de Decisão</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Analítico</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Tolerância a Risco</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Média</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Racionalidade</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Alta</td></tr>
            </table><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Comunicação</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">WhatsApp</span><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">E-mail</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Valores de Schwartz</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Segurança</span></div></div>
            </div>
            
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Axiomas e Valores</div>
              <div style="background:#f5f3ff;border-radius:8px;padding:14px;margin-bottom:12px;">
                <p style="font-size:10px;font-weight:600;color:#7c3aed;margin-bottom:4px;">Visão de Mundo</p>
                <p style="font-size:13px;color:#27272a;font-style:italic;line-height:1.55;">"Vale o esforço"</p>
              </div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Valores Centrais</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Família</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Anti-valores</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Desperdício</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Princípios Éticos</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Transparência</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Prioridades de Vida</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Saúde</span></div></div>
            </div>
            
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Conhecimento de Domínio</div>
              <div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Pontos de Conhecimento</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Excel</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Tópicos Especialista</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Gestão</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Conhecimento Intermediário</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Dados</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Desconhece</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Blockchain</span></div></div><table style="border-collapse:collapse;width:100%;margin-top:10px;">
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Velocidade de Aprendizado</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Rápida</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Consciência de Marca</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Alta</td></tr>
            </table>
            </div>
            
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Consumo</div>
              <p style="font-size:13px;color:#27272a;line-height:1.65;">Compra online.</p>
            </div>
            
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Comportamento</div>
              <p style="font-size:13px;color:#27272a;line-height:1.65;">Rotina corrida.</p><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Ganhos</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Tempo</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Dores</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Fila</span></div></div><div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">Necessidades</p><div><span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">Praticidade</span></div></div>
            </div>
            
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Psicologia</div>
              <p style="font-size:13px;color:#27272a;line-height:1.65;margin-bottom:8px;"><strong>Tensão Central:</strong> Carreira x família</p><p style="font-size:13px;color:#27272a;line-height:1.65;margin-bottom:8px;"><strong>Vulnerabilidades e Medos:</strong> Medo de errar</p><p style="font-size:13px;color:#27272a;line-height:1.65;"><strong>Objetivos e Motivações:</strong> Crescer</p>
            </div><div style="page-break-before:always;"></div>
            <div style="display:flex;align-items:center;gap:16px;margin-bottom:16px;margin-top:24px;">
              <img src="avatar(Bruno Lima|Masculino|61)" width="56" height="56" style="border-radius:50%;border:2px solid #e4e4e7;" />
              <div>
                <div style="font-size:20px;font-weight:700;color:#18181b;">Bruno Lima</div>
                <div style="font-size:13px;color:#71717a;">Aposentado · 61 anos</div>
              </div>
            </div>
            <p style="font-size:13px;color:#52525b;line-height:1.65;margin-bottom:8px;">Sem extras.</p>
            
            
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Demografia</div>
              
            <table style="border-collapse:collapse;width:100%;">
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Idade</td><td style="font-size:13px;color:#27272a;padding:4px 0;">61 anos</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Gênero</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Masculino</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Cidade</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Curitiba</td></tr>
              
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Ocupação</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Aposentado</td></tr>
              
              
              
              
              
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Filhos</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Não</td></tr>
              
              
            </table>
            </div>
            
            
            
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Personalidade (OCEAN)</div>
              <div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Abertura</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:0%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">0%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Conscienciosidade</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:0%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">0%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Extroversão</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:0%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">0%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Amabilidade</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:0%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">0%</span>
              </div><div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
                <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">Neuroticismo</span>
                <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
                  <div style="width:0%;height:100%;background:#7c3aed;border-radius:3px;"></div>
                </div>
                <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">0%</span>
              </div><table style="border-collapse:collapse;width:100%;margin-top:10px;">
              
              
              
              
            </table>
            </div>
            
            
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Conhecimento de Domínio</div>
              <table style="border-collapse:collapse;width:100%;margin-top:10px;">
              
              
            </table>
            </div>
            
            
            

          <div style="margin-top:32px;padding-top:14px;border-top:1px solid #e4e4e7;font-size:10px;color:#a1a1aa;text-align:center;">
            Gerado por Flint
          </div>
        </body>
        </html>"
      `);
    });

    it("usa singular no contador quando há uma única persona", () => {
      exportGroupPDF(grupo(), [personaMinima()]);

      const html = htmlGerado();
      expect(html).toContain("1 persona<");
      // A primeira persona nunca ganha quebra de página nem a margem superior
      // do cabeçalho (`margin-top:24px` isolado também aparece em sectionHtml,
      // por isso a asserção casa o par completo do header).
      expect(html).not.toContain("page-break-before:always");
      expect(html).not.toContain("margin-bottom:16px;margin-top:24px;");
    });

    it("quebra página a partir da segunda persona", () => {
      exportGroupPDF(grupo(), [personaMinima(), personaMinima()]);

      const html = htmlGerado();
      expect(html).toContain("2 personas<");
      expect(html.match(/page-break-before:always/g)).toHaveLength(1);
    });

    it("avisa grupo vazio e não abre janela", () => {
      exportGroupPDF(grupo(), []);

      expect(openMock).not.toHaveBeenCalled();
      expect(toast.warning).toHaveBeenCalledWith("Grupo vazio", {
        description: "Nenhuma persona encontrada neste grupo.",
      });
    });

    it("avisa pop-up bloqueado", () => {
      openMock.mockReturnValue(null);

      exportGroupPDF(grupo(), [personaMinima()]);

      expect(toast.error).toHaveBeenCalledWith("Nao foi possivel exportar", {
        description: "O navegador bloqueou a janela de impressao. Habilite pop-ups para este site.",
      });
    });

    it("avisa sucesso com a contagem de personas", () => {
      exportGroupPDF(grupo(), [personaMinima(), personaCompleta()]);

      expect(toast.success).toHaveBeenCalledWith("Download iniciado", {
        description: 'Grupo "A" & B — 2 personas',
      });
    });
  });

  /* ── Seções exportadas isoladamente ─────────────────── */

  describe("seções exportadas", () => {
    it("demografiaSectionHtml rende os campos fixos + os atributos custom", () => {
      expect(demografiaSectionHtml(personaCompleta())).toMatchInlineSnapshot(`
        "
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Demografia</div>
              
            <table style="border-collapse:collapse;width:100%;">
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Idade</td><td style="font-size:13px;color:#27272a;padding:4px 0;">34 anos</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Gênero</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Feminino</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Cidade</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Recife</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Bairro</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Boa Viagem</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Ocupação</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Gerente &amp; Coach</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Cargo</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Gerente de TI</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Educação</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Superior</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Renda Familiar</td><td style="font-size:13px;color:#27272a;padding:4px 0;">R$ 12.000</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Classe Social</td><td style="font-size:13px;color:#27272a;padding:4px 0;">B2</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Estado Civil</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Casada</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Filhos</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Sim (2)</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Idade dos Filhos</td><td style="font-size:13px;color:#27272a;padding:4px 0;">5 e 9</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Região</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Nordeste</td></tr>
            </table>
            </div>"
      `);
    });

    it('demografiaSectionHtml escreve "Não" em Filhos quando o valor é 0', () => {
      const html = demografiaSectionHtml(personaMinima());
      expect(html).toContain("Não");
      expect(html).not.toContain("Sim (");
    });

    it("firmograficosSectionHtml rende os campos B2B fixos + os atributos custom", () => {
      expect(firmograficosSectionHtml(personaCompleta())).toMatchInlineSnapshot(`
        "
            <div style="margin-top:24px;page-break-inside:avoid;">
              <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">Firmográfico</div>
              <table style="border-collapse:collapse;width:100%;">
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Características da Empresa</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Média empresa</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Responsabilidades Profissionais</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Time de 8</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Processo de Decisão</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Comitê</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Exposição a Risco</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Média</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Ambição e Evolução</td><td style="font-size:13px;color:#27272a;padding:4px 0;">Diretoria</td></tr>
              <tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">Porte</td><td style="font-size:13px;color:#27272a;padding:4px 0;">500+</td></tr>
            </table>
            </div>"
      `);
    });

    it("firmograficosSectionHtml devolve vazio quando o b2b existe mas está todo vazio", () => {
      expect(firmograficosSectionHtml({ ...personaMinima(), b2b: {} })).toBe("");
    });
  });
});
