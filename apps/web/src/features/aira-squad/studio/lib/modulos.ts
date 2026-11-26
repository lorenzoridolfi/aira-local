/**
 * Os módulos do entregável na autoria — a chain de herança do lado do Estúdio.
 *
 *   método `gera:` → agente (repertório) → elenco → squad `entregavel.modulos`
 *
 * Espelho de `corpus/graph.py::_violacoes_da_heranca_de_modulos` (07/09), com
 * a mesma distinção que sustenta tudo: **herdar é poder, não fazer**. O elenco
 * DISPONIBILIZA (a união do `gera:` dos métodos de quem senta na mesa, mais os
 * módulos do orquestrador e do sistema do layout da forma); o squad ESCOLHE
 * (`deliverableModules`); e uma fase ALIMENTA (`blocos_do_entregavel`). O que
 * este arquivo deriva, deriva dos dados — nada aqui é hardcode de forma.
 *
 * A fonte é `src/mocks/modulos-corpus.json`, gerado do corpus real pelo parser
 * real (`apps/api-ai-squad/scripts/gera_fixture_modulos.py`), enquanto a rota
 * autenticada do painel não existe — o mesmo papel do `studio-corpus.json`.
 *
 * Vocabulário: em string visível a peça é **componente** (do entregável); no
 * código, no corpus e no glossário é **módulo**.
 */

import modulosCorpusJson from "@/mocks/modulos-corpus.json";

import type { StudioAgent, StudioRecipe, StudioSquad } from "./studio-types";

export type ModuloOrigem = "metodo" | "orquestrador" | "sistema";

/** Um módulo como o corpus o descreve (`modulos/<slug>/modulo.yaml` + `contrato.json`). */
export interface StudioModulo {
  slug: string;
  nome: string;
  descricao: string;
  origem: ModuloOrigem;
  modes: string[];
  requer: string[];
  /** O pedaço do exemplo da síntese que o módulo possui — é sobre ele que o
      preview do componente é desenhado. */
  contrato: Record<string, unknown>;
  /** Quantos itens o componente comporta: o (min, max) da regra de cardinalidade
      do contrato. Null = não limita. A revisão confere contra o que a fase que o
      alimenta produz (PRD v2 H14.13). */
  capacidade?: { min: number; max: number | null } | null;
  /** O texto dos dois arquivos da pasta, como estão no corpus: a ficha do componente
      os mostra como os prompts dele (o `contrato.json` é o que o modelo lê para
      preencher o bloco). Opcional porque fixture de teste antiga não o traz. */
  arquivos?: Partial<Record<ArquivoDoModulo, string>>;
}

/** Os arquivos da pasta do módulo, na ordem em que a ficha os mostra. */
export const ARQUIVOS_DO_MODULO = ["modulo.yaml", "contrato.json"] as const;
export type ArquivoDoModulo = (typeof ARQUIVOS_DO_MODULO)[number];

/** Uma aba do `layout.json` como a fixture a traz (chaves em português, as
    do corpus). Um item que é lista é um GRUPO, como em `readout-modules/types`. */
export interface AbaDaForma {
  valor: string;
  rotulo: string;
  modulos: (string | string[])[];
}

export interface LayoutDaForma {
  cabecalho: string | null;
  /** A ordem de montagem — todo módulo que a forma mostra. */
  modulos: string[];
  /** As abas da forma: quais módulos, em qual, em que ordem. Só a tela lê
      (o motor lê `modulos`); ausente em template sem abas. */
  abas?: AbaDaForma[];
}

export interface ModulosCorpus {
  _generated: { command: string; corpusHash: string; counts: Record<string, number> };
  modulos: Record<string, StudioModulo>;
  /** método → módulos que ele gera (`gera:` do card). Só os que declaram. */
  gera: Record<string, string[]>;
  /** método → `validacao-humana:` do card (23/09): o método pede o usuário.
      Só os que declaram; opcional porque fixtures de teste antigas não trazem
      a chave. */
  validacaoHumana?: Record<string, { grau: "sugerida" | "obrigatoria"; motivo: string }>;
  /** caminho do template (`library/visual-artifacts/readout-<forma>.html`) → layout. */
  layouts: Record<string, LayoutDaForma>;
}

let cache: ModulosCorpus | null = null;

export function loadModulosCorpus(): ModulosCorpus {
  cache ??= modulosCorpusJson as unknown as ModulosCorpus;
  return cache;
}

/** Os módulos que um método gera, na ordem do card. Vazio = o card não declara. */
export function modulosGeradosPor(methodSlug: string, corpus: ModulosCorpus): StudioModulo[] {
  return (corpus.gera[methodSlug] ?? [])
    .map((slug) => corpus.modulos[slug])
    .filter((m): m is StudioModulo => Boolean(m));
}

/** O exemplo sobre o qual o preview de um módulo é desenhado: o contrato dele
    mais o dos módulos que ele `requer` (a matriz precisa dos critérios),
    transitivamente. Mescla rasa por seção, funda um nível — é o que
    `_exemplo_montado` faz no motor. */
export function exemploDoModulo(slug: string, corpus: ModulosCorpus): Record<string, unknown> {
  return exemploMontado([slug], corpus);
}

/** O exemplo do entregável INTEIRO: os contratos dos módulos dados, mais os
    que eles `requer`, mesclados na ordem — o `_exemplo_montado` do motor
    (`v2/engine/deliverable.py`) feito aqui, para a vista Entregável desenhar
    o documento real sobre ele. */
export function exemploMontado(slugs: readonly string[], corpus: ModulosCorpus): Record<string, unknown> {
  const vistos = new Set<string>();
  const ordem: string[] = [];
  const visita = (s: string) => {
    if (vistos.has(s)) return;
    vistos.add(s);
    for (const dep of corpus.modulos[s]?.requer ?? []) visita(dep);
    ordem.push(s);
  };
  for (const slug of slugs) visita(slug);
  const out: Record<string, unknown> = {};
  for (const s of ordem) {
    for (const [secao, valor] of Object.entries(corpus.modulos[s]?.contrato ?? {})) {
      if (secao.startsWith("_")) continue;
      const atual = out[secao];
      if (
        atual &&
        typeof atual === "object" &&
        !Array.isArray(atual) &&
        valor &&
        typeof valor === "object" &&
        !Array.isArray(valor)
      ) {
        out[secao] = { ...(atual as object), ...(valor as object) };
      } else {
        out[secao] = valor;
      }
    }
  }
  return out;
}

/** Um módulo disponível e QUEM o traz: os agentes do elenco cujo repertório tem
    um método que o gera. Vazio para os do orquestrador e do sistema. */
export interface ModuloDisponivel {
  modulo: StudioModulo;
  /** agente → métodos dele que geram o módulo. */
  trazidoPor: { agentSlug: string; agentName: string; metodos: string[] }[];
}

/** Quem senta na mesa do squad: o elenco e o sintetizador, que senta sem estar nele. */
export function mesaDoSquad(squad: Pick<StudioSquad, "members" | "synthesizerAgent">): Set<string> {
  const mesa = new Set(squad.members.map((m) => m.agentSlug));
  if (squad.synthesizerAgent) mesa.add(squad.synthesizerAgent);
  return mesa;
}

/** O que muda a conta dos disponíveis por fora do corpus (29/10). */
export interface OpcoesDeDisponiveis {
  /** O `gera` que veio do banco (`generates` na lista de métodos): vence o da fixture
      método a método, inclusive vazio. Método sem entrada aqui segue com o da fixture. */
  gera?: Record<string, string[]>;
  /** Os componentes publicados no banco (`useComponentesDoBanco`): fora deles nada entra,
      porque o `PUT` recusaria. `null` (a rota ainda não respondeu) não filtra nada. */
  noBanco?: ReadonlySet<string> | null;
}

/**
 * O que o squad PODE mostrar: a união do `gera:` dos métodos de quem está no
 * elenco (mais o sintetizador, que senta na mesa sem estar nele), mais os
 * módulos do orquestrador e do sistema que o layout da forma conhece — esses
 * não vêm de método, vêm da síntese e do motor, e são da forma. Com `opcoes`
 * (29/10), o `gera` do banco e a lista de componentes publicados entram na conta.
 */
export function modulosDisponiveis(
  squad: StudioSquad,
  readoutTemplate: string | null,
  agents: readonly StudioAgent[],
  corpus: ModulosCorpus,
  opcoes?: OpcoesDeDisponiveis,
): ModuloDisponivel[] {
  const porSlug = new Map(agents.map((a) => [a.slug, a]));
  const mesa = mesaDoSquad(squad);
  const geraDe = (metodo: string) => opcoes?.gera?.[metodo] ?? corpus.gera[metodo] ?? [];

  const trazidoPor = new Map<string, ModuloDisponivel["trazidoPor"]>();
  for (const agentSlug of mesa) {
    const agente = porSlug.get(agentSlug);
    if (!agente) continue;
    const metodosPorModulo = new Map<string, string[]>();
    for (const b of agente.methodBindings) {
      for (const slug of geraDe(b.methodSlug)) {
        const lista = metodosPorModulo.get(slug) ?? [];
        if (!lista.includes(b.methodSlug)) lista.push(b.methodSlug);
        metodosPorModulo.set(slug, lista);
      }
    }
    for (const [slug, metodos] of metodosPorModulo) {
      const lista = trazidoPor.get(slug) ?? [];
      lista.push({ agentSlug, agentName: agente.name, metodos });
      trazidoPor.set(slug, lista);
    }
  }

  const out: ModuloDisponivel[] = [];
  for (const [slug, quem] of trazidoPor) {
    const modulo = corpus.modulos[slug];
    if (modulo) out.push({ modulo, trazidoPor: quem });
  }
  const layout = readoutTemplate ? corpus.layouts[readoutTemplate] : undefined;
  for (const slug of layout?.modulos ?? []) {
    const modulo = corpus.modulos[slug];
    if (modulo && modulo.origem !== "metodo" && !trazidoPor.has(slug)) {
      out.push({ modulo, trazidoPor: [] });
    }
  }
  const noBanco = opcoes?.noBanco ?? null;
  return noBanco ? out.filter((d) => noBanco.has(d.modulo.slug)) : out;
}

/** O que o squad MOSTRA. Declarado (`deliverableModules`) vence; sem
    declaração, o layout da forma decide, como sempre decidiu — e a tela diz
    que é herdado, para ninguém achar que alguém escolheu. */
export function modulosEscolhidos(
  squad: StudioSquad,
  readoutTemplate: string | null,
  corpus: ModulosCorpus,
): { slugs: string[]; herdadoDaForma: boolean } {
  const declarados = squad.deliverableModules ?? [];
  if (declarados.length > 0) return { slugs: declarados, herdadoDaForma: false };
  const layout = readoutTemplate ? corpus.layouts[readoutTemplate] : undefined;
  return { slugs: layout?.modulos ?? [], herdadoDaForma: true };
}

/** Os nomes que `blocos_do_entregavel` de uma fase cita (string, lista ou as
    chaves de um mapa) — o mesmo `_blocos_nomeados` do motor. */
export function blocosNomeados(readoutBlock: unknown): string[] {
  if (readoutBlock == null) return [];
  if (typeof readoutBlock === "string") return [readoutBlock];
  if (Array.isArray(readoutBlock))
    return readoutBlock.filter((b): b is string => typeof b === "string");
  if (typeof readoutBlock === "object") return Object.keys(readoutBlock as object);
  return [];
}

/** As fases cujo `blocos_do_entregavel` nomeia o módulo. */
export function fasesQueAlimentam(recipe: StudioRecipe, slug: string): StudioRecipe["phases"] {
  return recipe.phases.filter((p) => blocosNomeados(p.spec.fields?.readoutBlock).includes(slug));
}
