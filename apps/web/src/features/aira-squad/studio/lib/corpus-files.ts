/**
 * Os ARQUIVOS do squad — o que a aba Code mostra, ancora e lê de volta.
 *
 * Um squad não é um documento só: a identidade, o elenco e a verificação final
 * moram no manifesto (`crew_data/squads/<slug>.yaml`); os papéis e as fases
 * moram na RECEITA (`crew_data/engine/session-recipes/<slug>.md`), que é
 * compartilhada com os outros squads que a usam. A aba Code mostra os dois com
 * o caminho real, porque é isso que a estante do git mostraria — e é a única
 * forma de a tela dizer a verdade sobre o que uma edição alcança.
 *
 * Três responsabilidades, e nenhuma a mais:
 *
 *  1. **montar** o texto de cada arquivo (a forma de autoria vem do
 *     `yaml-phase-doc.ts`);
 *  2. **ancorar**: para cada nó da árvore do compor, a faixa de linhas que lhe
 *     corresponde — é o que faz clicar em "Contexto" levar às linhas do
 *     contexto, em vez de só abrir o arquivo;
 *  3. **ler de volta**: o texto editado vira `StudioSquad`/`StudioRecipe` ou
 *     falha com uma frase que diz onde. A recusa de chave desconhecida espelha
 *     o `extra="forbid"` do `RecipePhaseDoc`: o que o motor recusaria ao
 *     ingerir, a tela recusa antes de gravar.
 *
 * ⚠️ O corpo em prosa do `.md` da receita (o "Quando usar", as notas de
 * condução) NÃO viaja na fixture — `StudioRecipe` não tem `body`. Por isso o
 * arquivo da receita aparece rotulado como front matter: é a parte que o
 * Estúdio autora, e prometer o arquivo inteiro seria promessa falsa.
 */

import { parse as parseYaml } from "yaml";
import { doArquivo } from "../compose/sections/busca-na-web";

import {
  emitirPares,
  itemDeLista,
  paresDaFase,
  paresDoManifesto,
  paresDosMembros,
} from "./yaml-phase-doc";
import type {
  BuscaDoAgente,
  Participation,
  PhaseSpec,
  PhaseSpecFields,
  PhaseSpecInject,
  StudioPhase,
  StudioRecipe,
  StudioRecipeRole,
  StudioSquad,
  StudioDeliverableTab,
  StudioSquadMember,
} from "./studio-types";

export type CorpusFileId = "manifest" | "recipe";

/** Um arquivo do corpus como a aba Code o mostra. */
export interface CorpusFile {
  id: CorpusFileId;
  /** Pasta REAL dentro do repositório do corpus — é o que agrupa os cards. */
  dir: string;
  name: string;
  /** Selo curto: o que este texto é DENTRO do arquivo (quando não é tudo). */
  nota?: string;
  /** Uma frase sobre o alcance de editar aqui. */
  alcance: string;
  text: string;
  /** Faixa [primeira, última] de linha (1-based) por nó da árvore do compor. */
  anchors: Record<string, [number, number]>;
}

/* ── montagem ─────────────────────────────────────────────────────────────── */

/** Acumula linhas guardando em que faixa cada nó da árvore caiu. */
function documento() {
  const linhas: string[] = [];
  const anchors: Record<string, [number, number]> = {};
  return {
    push(novas: readonly string[], ancoras: readonly string[] = []) {
      if (novas.length === 0) return;
      const de = linhas.length + 1;
      linhas.push(...novas);
      const ate = linhas.length;
      for (const a of ancoras) {
        const atual = anchors[a];
        // Chaves do mesmo nó não são contíguas (`lifecycle` fica no meio da
        // identidade): a faixa é do primeiro ao último, e o meio vem junto.
        anchors[a] = atual ? [Math.min(atual[0], de), Math.max(atual[1], ate)] : [de, ate];
      }
    },
    get texto() {
      return linhas.join("\n");
    },
    anchors,
  };
}

/** Qual nó da árvore cada chave do manifesto pertence. */
const NO_DA_CHAVE: Record<string, readonly string[]> = {
  name: ["group:def", "def:identity"],
  recipe: ["group:def", "def:identity"],
  description: ["group:def", "def:identity"],
  lifecycle: ["group:def", "def:identity"],
  language: ["group:def", "def:identity"],
  orchestrator: ["group:def", "def:identity"],
  context: ["group:def", "def:context"],
  posture: ["group:def", "def:posture"],
  deliverable_template: ["group:result", "result:deliverable"],
  deliverable_modules: ["group:result", "result:deliverable"],
  deliverable_tabs: ["group:result", "result:deliverable"],
  quality_gate: ["group:result", "result:gate"],
  // A busca na web do squad mora no bloco 2, com a postura (21/10).
  inject_default: ["group:def", "def:posture"],
  source_policy: ["group:def", "def:posture"],
};

function arquivoDoManifesto(squad: StudioSquad): CorpusFile {
  const d = documento();
  for (const [chave, valor] of paresDoManifesto(squad)) {
    if (chave === "members") {
      const membros = paresDosMembros(squad);
      if (membros.length === 0) continue;
      d.push(["members:"], ["group:cast"]);
      // Um papel com vários ocupantes dá o id do PAPEL ao primeiro e sufixa os
      // demais — o mesmo vocabulário de `compose-tree`, senão a árvore aponta
      // para uma linha que não é a daquele agente.
      const vistos = new Map<string, number>();
      for (const pares of membros) {
        const role = String(pares[0][1]);
        const agente = String(pares[1][1]);
        const n = vistos.get(role) ?? 0;
        vistos.set(role, n + 1);
        d.push(itemDeLista(pares), [
          "group:cast",
          n === 0 ? `cast:${role}` : `cast:${role}#${agente}`,
        ]);
      }
      continue;
    }
    d.push(emitirPares([[chave, valor]]), NO_DA_CHAVE[chave] ?? []);
  }

  return {
    id: "manifest",
    dir: "crew_data/squads",
    name: `${squad.slug}.yaml`,
    alcance: "só este squad",
    text: d.texto,
    anchors: d.anchors,
  };
}

function arquivoDaReceita(recipe: StudioRecipe): CorpusFile {
  const d = documento();
  d.push(["---"]);
  d.push(emitirPares([["name", recipe.name]]));
  d.push(emitirPares([["type", "recipe"]]));
  d.push(emitirPares([["backbone", recipe.backbone]]));
  d.push(emitirPares([["readout-template", recipe.readoutTemplate]]), [
    "group:result",
    "result:deliverable",
  ]);

  const papeis = [...recipe.roles].sort((a, b) => a.ordinal - b.ordinal);
  if (papeis.length > 0) {
    d.push(["roles:"], ["group:cast"]);
    for (const r of papeis) {
      d.push(
        itemDeLista([
          ["id", r.roleId],
          ["archetype", r.archetype],
          ["hint", r.hint],
          ["min", r.minCount],
          ["max", r.maxCount],
        ]),
        ["group:cast", `cast:${r.roleId}`],
      );
    }
  }

  const fases = [...recipe.phases].sort((a, b) => a.ordinal - b.ordinal);
  if (fases.length > 0) {
    // `result:limits` é o teto de cada fase (`budget`) — ele não tem bloco
    // próprio no arquivo, então ancora no bloco inteiro das fases.
    d.push(["phases:"], ["group:process", "group:result", "result:limits"]);
    for (const fase of fases) {
      d.push(itemDeLista([["id", fase.phaseId], ...paresDaFase(fase.spec)]), [
        "group:process",
        "group:result",
        "result:limits",
        `phase:${fase.phaseId}`,
      ]);
    }
  }
  d.push(["---"]);

  return {
    id: "recipe",
    dir: "crew_data/engine/session-recipes",
    name: `${recipe.slug}.md`,
    nota: "front matter",
    // O aviso mora aqui porque é aqui que a edição acontece: a receita é
    // compartilhada, e mexer nela alcança quem o autor não vê.
    alcance: "todos os squads que usam este processo",
    text: d.texto,
    anchors: d.anchors,
  };
}

/** Os arquivos do squad, na ordem em que a estante os mostraria. */
export function buildCorpusFiles(squad: StudioSquad, recipe: StudioRecipe): CorpusFile[] {
  return [arquivoDoManifesto(squad), arquivoDaReceita(recipe)];
}

/* ── leitura de volta ─────────────────────────────────────────────────────── */

function falha(mensagem: string): never {
  throw new Error(mensagem);
}

function texto(v: unknown, onde: string): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return falha(`O campo "${onde}" precisa ser texto. Ponha o valor entre aspas.`);
}

function textoObrigatorio(v: unknown, onde: string): string {
  const t = texto(v, onde).trim();
  return t === "" ? falha(`O campo "${onde}" está vazio. Escreva um valor.`) : t;
}

function textoOuNulo(v: unknown, onde: string): string | null {
  return v === null || v === undefined ? null : texto(v, onde);
}

function lista(v: unknown, onde: string): unknown[] {
  if (v === null || v === undefined) return [];
  if (!Array.isArray(v)) return falha(`O campo "${onde}" precisa ser uma lista. Use um "-" por item.`);
  return v;
}

function listaDeTexto(v: unknown, onde: string): string[] {
  return lista(v, onde).map((item, i) => texto(item, `${onde}[${i}]`));
}

function mapa(v: unknown, onde: string): Record<string, unknown> | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "object" || Array.isArray(v)) {
    return falha(`O bloco "${onde}" precisa ser um mapa de "chave: valor".`);
  }
  return v as Record<string, unknown>;
}

function mapaDeTexto(v: unknown, onde: string): Record<string, string> {
  const m = mapa(v, onde);
  if (!m) return {};
  return Object.fromEntries(
    Object.entries(m).map(([k, valor]) => [k, texto(valor, `${onde}.${k}`)]),
  );
}

function numeroOuNulo(v: unknown, onde: string): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  return falha(`O campo "${onde}" precisa ser um número.`);
}

function numeroOuBooleano(v: unknown, onde: string): number | boolean | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number" || typeof v === "boolean") return v;
  return falha(`O campo "${onde}" precisa ser um número ou true/false.`);
}

function booleano(v: unknown, onde: string): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === "boolean") return v;
  return falha(`O campo "${onde}" precisa ser true ou false.`);
}

/** Espelho do `extra="forbid"` do motor: chave que ele recusaria ao ingerir é
    recusada aqui, antes de virar rascunho que não sobe. */
function soConhecidas(obj: Record<string, unknown>, conhecidas: readonly string[], onde: string) {
  for (const k of Object.keys(obj)) {
    if (conhecidas.includes(k)) continue;
    const lugar = onde ? ` em ${onde}` : "";
    falha(`Chave desconhecida "${k}"${lugar}. Corrija o nome ou apague a linha.`);
  }
}

interface PosicaoDoErro {
  linePos?: [{ line: number }];
}

/** Lê o YAML e devolve o mapa do topo — erro de sintaxe vira frase com linha. */
function lerYaml(bruto: string): Record<string, unknown> {
  let dados: unknown;
  try {
    dados = parseYaml(bruto);
  } catch (e) {
    const linha = (e as PosicaoDoErro).linePos?.[0]?.line;
    falha(
      linha
        ? `YAML inválido na linha ${linha}. Confira a indentação e as aspas.`
        : "YAML inválido. Confira a indentação e as aspas.",
    );
  }
  if (dados === null || dados === undefined) return {};
  return mapa(dados, "documento") ?? {};
}

const CHAVES_DO_MANIFESTO = [
  "name",
  "recipe",
  "description",
  "lifecycle",
  "language",
  "orchestrator",
  "context",
  // N2.7 + N2.4/N2.5 — o estratégico e as colunas dormentes do schema.
  "context_strategic",
  "validation_state",
  "scope",
  "owner",
  "origin_slug",
  "origin_revision",
  "posture",
  "members",
  "synthesizer",
  // O template é do SQUAD (`entregavel.template:`), como no corpus real; a
  // receita ainda o carrega no frontmatter e vale como fallback (10/09, noite).
  "deliverable_template",
  "deliverable_modules",
  // As abas do entregável (10/09, noite) — o caminho para `entregavel.abas:`.
  "deliverable_tabs",
  "quality_gate",
  // A busca na web do squad (spec 2026-10-19 §10.4.1, 21/10): o padrão das fases
  // novas e a política de fonte, `leitura_padrao` e `politica_de_fonte` no corpus.
  "inject_default",
  "source_policy",
] as const;

/**
 * O manifesto editado de volta em `StudioSquad`.
 *
 * `slug`, `origin` e `rationale` vêm do rascunho atual: não estão no documento
 * (o slug é o nome do arquivo, `origin` nasce no ingest, e o `rationale` é
 * comentário canonicalizado), e inventá-los aqui apagaria o que já existe.
 */
export function manifestoDeTexto(bruto: string, base: StudioSquad): StudioSquad {
  const doc = lerYaml(bruto);
  soConhecidas(doc, CHAVES_DO_MANIFESTO, "");

  const receita = textoObrigatorio(doc.recipe, "recipe");
  if (receita !== base.recipeSlug) {
    falha(
      `Trocar o processo ainda não é possível por aqui. Mantenha "recipe: ${base.recipeSlug}".`,
    );
  }

  const ciclo = textoOuNulo(doc.lifecycle, "lifecycle");
  if (ciclo !== null && ciclo !== "draft" && ciclo !== "published") {
    falha(`O campo "lifecycle" aceita draft ou published.`);
  }

  const orquestrador = mapa(doc.orchestrator, "orchestrator");
  if (orquestrador) soConhecidas(orquestrador, ["title"], "orchestrator");

  const gate = mapa(doc.quality_gate, "quality_gate");
  if (gate) {
    soConhecidas(gate, ["enabled", "rubric", "grounding", "judge_model", "samples"], "quality_gate");
  }

  // A busca na web do squad: `web` só é lida como `true`; qualquer outra coisa é o
  // "não" que a ausência já diz. A política sem nada declarado volta como `null`,
  // igual ao que o emissor faz, para o round-trip fechar.
  const padrao = mapa(doc.inject_default, "inject_default");
  if (padrao) soConhecidas(padrao, ["web"], "inject_default");
  const webPorPadrao =
    padrao?.web === undefined || padrao.web === null
      ? null
      : booleano(padrao.web, "inject_default.web")
        ? true
        : null;
  const politica = mapa(doc.source_policy, "source_policy");
  if (politica) soConhecidas(politica, ["domains", "cite_url"], "source_policy");
  const dominios = politica?.domains === undefined ? [] : listaDeTexto(politica.domains, "source_policy.domains");
  const citaUrl =
    politica?.cite_url === undefined || politica.cite_url === null
      ? false
      : booleano(politica.cite_url, "source_policy.cite_url");
  const politicaDeFonte = dominios.length > 0 || citaUrl ? { domains: dominios, citeUrl: citaUrl } : null;

  // N2.4/N2.5 — mesmo vocabulário dos Literais de `corpus/entities.py`.
  const estado = textoOuNulo(doc.validation_state, "validation_state");
  if (estado !== null && !["rascunho", "ensaiado", "em_uso", "curado"].includes(estado)) {
    falha(`O campo "validation_state" aceita: rascunho, ensaiado, em_uso, curado.`);
  }
  const ambito = textoOuNulo(doc.scope, "scope");
  if (ambito !== null && !["pessoal", "time", "organizacao", "aposentado"].includes(ambito)) {
    falha(`O campo "scope" aceita: pessoal, time, organizacao, aposentado.`);
  }

  const abas = lista(doc.deliverable_tabs, "deliverable_tabs").map((item, i): StudioDeliverableTab => {
    const onde = `deliverable_tabs[${i}]`;
    const a = mapa(item, onde) ?? falha(`O item ${onde} precisa ter value, label e modules.`);
    soConhecidas(a, ["value", "label", "modules"], onde);
    return {
      value: textoObrigatorio(a.value, `${onde}.value`),
      label: textoObrigatorio(a.label, `${onde}.label`),
      // Um item que é lista é um GRUPO (módulos do mesmo assunto), como no `layout.json`.
      modulos: lista(a.modules, `${onde}.modules`).map((m, j) =>
        Array.isArray(m) ? listaDeTexto(m, `${onde}.modules[${j}]`) : texto(m, `${onde}.modules[${j}]`),
      ),
    };
  });

  const membros = lista(doc.members, "members").map((item, i): StudioSquadMember => {
    const onde = `members[${i}]`;
    const m = mapa(item, onde) ?? falha(`O item ${onde} precisa ter role e agent.`);
    soConhecidas(m, ["role", "agent", "dossier", "model", "sustain"], onde);
    const sustain = textoOuNulo(m.sustain, `${onde}.sustain`);
    if (sustain !== null && !["low", "medium", "high"].includes(sustain)) {
      falha(`O campo "${onde}.sustain" aceita: low, medium, high.`);
    }
    return {
      role: textoObrigatorio(m.role, `${onde}.role`),
      agentSlug: textoObrigatorio(m.agent, `${onde}.agent`),
      dossierSlug: textoOuNulo(m.dossier, `${onde}.dossier`),
      // N2.2/N2.3 — motor do especialista e sustentação.
      model: textoOuNulo(m.model, `${onde}.model`),
      sustain,
      ordinal: i,
    };
  });

  return {
    ...base,
    name: textoObrigatorio(doc.name, "name"),
    recipeSlug: receita,
    description: texto(doc.description, "description"),
    // Sem a linha, o modelo diz publicado — é o default do documento.
    lifecycle: ciclo === "draft" ? "draft" : "published",
    language: texto(doc.language, "language"),
    orchestratorTitle: texto(orquestrador?.title, "orchestrator.title"),
    context: texto(doc.context, "context"),
    contextStrategic: texto(doc.context_strategic, "context_strategic"),
    validationState: estado,
    scope: ambito,
    owner: textoOuNulo(doc.owner, "owner"),
    originSlug: textoOuNulo(doc.origin_slug, "origin_slug"),
    originRevision: textoOuNulo(doc.origin_revision, "origin_revision"),
    posture: listaDeTexto(doc.posture, "posture"),
    members: membros,
    synthesizerAgent: textoOuNulo(doc.synthesizer, "synthesizer"),
    // Ausente no documento = não declarado; a chave só existe quando há lista.
    ...(doc.deliverable_modules === undefined
      ? {}
      : { deliverableModules: listaDeTexto(doc.deliverable_modules, "deliverable_modules") }),
    ...(doc.deliverable_tabs === undefined ? {} : { deliverableTabs: abas }),
    ...(doc.deliverable_template === undefined
      ? {}
      : { deliverableTemplate: textoOuNulo(doc.deliverable_template, "deliverable_template") }),
    // A chave só existe no objeto quando há valor, ou quando o rascunho já a tinha e o
    // documento a tirou (aí é `null`, o "não" que o emissor escreve): squad da fixture
    // sem as chaves volta sem elas, e o round-trip fecha igual.
    ...(webPorPadrao !== null || base.webByDefault !== undefined ? { webByDefault: webPorPadrao } : {}),
    ...(politicaDeFonte !== null || base.sourcePolicy !== undefined ? { sourcePolicy: politicaDeFonte } : {}),
    qualityGate: {
      enabled: gate?.enabled === undefined ? null : booleano(gate.enabled, "quality_gate.enabled"),
      rubric: textoOuNulo(gate?.rubric, "quality_gate.rubric"),
      grounding:
        gate?.grounding === undefined ? null : booleano(gate.grounding, "quality_gate.grounding"),
      judgeModel: textoOuNulo(gate?.judge_model, "quality_gate.judge_model"),
      samples: numeroOuNulo(gate?.samples, "quality_gate.samples"),
    },
  };
}

const CHAVES_DA_RECEITA = ["name", "type", "backbone", "readout-template", "roles", "phases"] as const;

const CHAVES_DA_FASE = [
  "id",
  "name",
  "primitive",
  "variant",
  "participants",
  "task",
  "tasks",
  "rounds",
  "slots",
  "gate",
  "hitl",
  "participation",
  "gate_required",
  "fields",
  "artifact",
  "inject",
  "budget",
  "units",
  "unit",
  "units_from",
  "consolidate",
  "rationale",
] as const;

const PARTICIPACOES: readonly Participation[] = [
  "none",
  "observe",
  "gate",
  "contribute",
  "collaborate",
];

function camposDaFase(v: unknown, onde: string): PhaseSpecFields | null {
  const m = mapa(v, onde);
  if (!m) return null;
  soConhecidas(m, ["notes", "example", "per_unit", "phase_level", "readout_block"], onde);
  return {
    notes: mapaDeTexto(m.notes, `${onde}.notes`),
    // `example`, `per_unit` e `readout_block` são polimórficos no corpus real
    // (dict|list|str): validar a forma aqui achataria o que o autor escreveu.
    example: m.example ?? null,
    perUnit: m.per_unit ?? null,
    phaseLevel: lista(m.phase_level, `${onde}.phase_level`),
    readoutBlock: m.readout_block ?? null,
  };
}

function injecaoDaFase(v: unknown, onde: string): PhaseSpecInject | null {
  const m = mapa(v, onde);
  if (!m) return null;
  soConhecidas(m, ["dossier", "methods", "record", "direct", "prior", "lens", "web"], onde);
  const lens = m.lens;
  const web = m.web;
  /* `leitura.web` (spec 2026-10-19 §10.4 e §10.4.3): `true` (todos), ou a lista de
     quem busca, cada item o slug ou `{slug: pergunta}`; o front a guarda como mapa
     (`busca-na-web.ts::doArquivo`). `false` e `null` são o "não" da ausência. */
  let quemBusca: true | Record<string, BuscaDoAgente> | null = null;
  if (web === true) quemBusca = true;
  else if (Array.isArray(web)) {
    const itens = web.map((item, i) => {
      if (typeof item === "string") return item;
      const par = mapa(item, `${onde}.web[${i}]`);
      if (!par || Object.keys(par).length !== 1) {
        return falha(`O item "${onde}.web[${i}]" precisa ser o slug de quem busca ou {slug: pergunta}.`);
      }
      const [[addr, valor]] = Object.entries(par);
      if (typeof valor === "string") return { [addr]: valor };
      const b = mapa(valor, `${onde}.web[${i}].${addr}`) ?? falha(`O item "${onde}.web[${i}].${addr}" precisa ser a pergunta ou {pergunta, sites}.`);
      soConhecidas(b, ["pergunta", "sites", "qualquer_fonte"], `${onde}.web[${i}].${addr}`);
      return {
        [addr]: {
          pergunta: b.pergunta === undefined ? "" : texto(b.pergunta, `${onde}.web[${i}].${addr}.pergunta`),
          sites: b.sites === undefined ? [] : listaDeTexto(b.sites, `${onde}.web[${i}].${addr}.sites`),
          ...(b.qualquer_fonte === undefined
            ? {}
            : { qualquer_fonte: booleano(b.qualquer_fonte, `${onde}.web[${i}].${addr}.qualquer_fonte`) }),
        },
      };
    });
    const lido = doArquivo(itens);
    quemBusca = Object.keys(lido).length > 0 ? lido : null;
  } else if (web !== undefined && web !== null && web !== false) {
    return falha(`O campo "${onde}.web" precisa ser true ou a lista de quem busca.`);
  }
  return {
    dossier: numeroOuBooleano(m.dossier, `${onde}.dossier`),
    methods: numeroOuBooleano(m.methods, `${onde}.methods`),
    record: numeroOuBooleano(m.record, `${onde}.record`),
    direct: numeroOuBooleano(m.direct, `${onde}.direct`),
    prior: lista(m.prior, `${onde}.prior`),
    // `lens: true` é açúcar do motor para "todos os participantes".
    lens: lens === undefined || lens === null ? null : typeof lens === "boolean" ? lens : lista(lens, `${onde}.lens`),
    /* Só entra no objeto quando o arquivo a traz, para o round-trip de fase sem a
       chave fechar igual. */
    ...(quemBusca !== null ? { web: quemBusca } : {}),
  };
}

function quantidade(v: unknown, onde: string): number | object | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  if (typeof v === "object" && !Array.isArray(v)) return v;
  return falha(`O campo "${onde}" precisa ser um número ou um mapa por assento.`);
}

function rotulo(v: unknown, onde: string): string | object | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return v;
  if (typeof v === "object" && !Array.isArray(v)) return v;
  return falha(`O campo "${onde}" precisa ser texto ou um mapa por assento.`);
}

function faseDeDoc(item: unknown, i: number): StudioPhase {
  const onde = `phases[${i}]`;
  const p = mapa(item, onde) ?? falha(`O item ${onde} precisa ter ao menos id e name.`);
  soConhecidas(p, CHAVES_DA_FASE, onde);

  const participacao = textoOuNulo(p.participation, `${onde}.participation`);
  if (participacao !== null && !PARTICIPACOES.includes(participacao as Participation)) {
    falha(`O campo "${onde}.participation" aceita: ${PARTICIPACOES.join(", ")}.`);
  }

  const spec: PhaseSpec = {
    name: texto(p.name, `${onde}.name`),
    primitive: texto(p.primitive, `${onde}.primitive`),
    variant: textoOuNulo(p.variant, `${onde}.variant`),
    participants: listaDeTexto(p.participants, `${onde}.participants`),
    // N2.1 — a tarefa da fase; `tasks` segue como nuance por assento.
    task: texto(p.task, `${onde}.task`),
    tasks: mapaDeTexto(p.tasks, `${onde}.tasks`),
    rounds: listaDeTexto(p.rounds, `${onde}.rounds`),
    slots: mapaDeTexto(p.slots, `${onde}.slots`),
    gate: textoOuNulo(p.gate, `${onde}.gate`),
    hitl: booleano(p.hitl, `${onde}.hitl`),
    artifact: textoOuNulo(p.artifact, `${onde}.artifact`),
    fields: camposDaFase(p.fields, `${onde}.fields`),
    inject: injecaoDaFase(p.inject, `${onde}.inject`),
    budget: numeroOuNulo(p.budget, `${onde}.budget`),
    units: quantidade(p.units, `${onde}.units`),
    unit: rotulo(p.unit, `${onde}.unit`),
    unitsFrom: textoOuNulo(p.units_from, `${onde}.units_from`),
    consolidate: textoOuNulo(p.consolidate, `${onde}.consolidate`),
    rationale: mapaDeTexto(p.rationale, `${onde}.rationale`),
    // Sempre presente (null = sem grau): a fixture emite a chave, e o
    // round-trip compara igual por igual.
    participation: participacao as Participation | null,
    // Só quando `true` (23/09): ausente é o default, e a chave não volta no parse.
    ...(booleano(p.gate_required, `${onde}.gate_required`) ? { gateRequired: true } : {}),
  };

  // `ordinal` é a POSIÇÃO no arquivo; o id fica onde o autor o escreveu — é a
  // invariante da tela 4 (reordenar renumera a exibição, nunca o id).
  return { phaseId: textoObrigatorio(p.id, `${onde}.id`), ordinal: i, spec };
}

/** A receita editada de volta. O `slug` é o nome do arquivo e não muda por aqui. */
export function receitaDeTexto(bruto: string, base: StudioRecipe): StudioRecipe {
  // O arquivo é um `.md`: as cercas delimitam o front matter, e só ele é YAML.
  const semCercas = bruto.replace(/^\s*---\r?\n/, "").replace(/\r?\n---\s*$/, "");
  const doc = lerYaml(semCercas);
  soConhecidas(doc, CHAVES_DA_RECEITA, "");

  const nome = textoObrigatorio(doc.name, "name");
  if (nome !== base.name) {
    falha(`Renomear o processo ainda não é possível por aqui. Mantenha "name: ${base.name}".`);
  }

  const papeis = lista(doc.roles, "roles").map((item, i): StudioRecipeRole => {
    const onde = `roles[${i}]`;
    const r = mapa(item, onde) ?? falha(`O item ${onde} precisa ter um id.`);
    soConhecidas(r, ["id", "archetype", "hint", "min", "max"], onde);
    return {
      roleId: textoObrigatorio(r.id, `${onde}.id`),
      archetype: texto(r.archetype, `${onde}.archetype`),
      hint: texto(r.hint, `${onde}.hint`),
      minCount: numeroOuNulo(r.min, `${onde}.min`),
      maxCount: numeroOuNulo(r.max, `${onde}.max`),
      ordinal: i,
    };
  });

  /* O corte de métodos (`injectMethods`, MET-16) é coluna do banco e não chave do
     arquivo: o texto não o traz, e trocar a fase pelo que foi lido o apagaria — e o
     `Continuar` do Processo gravaria "todos" no lugar do corte. A fase de mesmo id
     leva o valor que tinha. */
  const fases = lista(doc.phases, "phases")
    .map(faseDeDoc)
    .map((f) => {
      const anterior = base.phases.find((b) => b.phaseId === f.phaseId)?.spec.injectMethods;
      return anterior === undefined ? f : { ...f, spec: { ...f.spec, injectMethods: anterior } };
    });
  const ids = new Set<string>();
  for (const f of fases) {
    // Id repetido é silencioso e caro: `inject.prior` aponta por id, e duas
    // fases com o mesmo id fazem a injeção escolher uma delas sem avisar.
    if (ids.has(f.phaseId)) falha(`Há duas fases com id "${f.phaseId}". Dê um id único a cada uma.`);
    ids.add(f.phaseId);
  }

  return {
    ...base,
    name: nome,
    backbone: texto(doc.backbone, "backbone"),
    readoutTemplate: textoOuNulo(doc["readout-template"], "readout-template"),
    roles: papeis,
    phases: fases,
  };
}

/**
 * Aplica o texto de um arquivo no rascunho. Devolve a mensagem de erro, ou
 * `null` se coube.
 *
 * ⚠️ A leitura acontece AQUI, antes de chamar o setter — não dentro do updater.
 * O React chama o updater durante o render, e um `throw` lá dentro escapa deste
 * try/catch: em vez da frase no card, o autor via a tela inteira cair.
 */
export function aplicarArquivo(
  id: CorpusFileId,
  bruto: string,
  rascunho: {
    squad: StudioSquad;
    recipe: StudioRecipe;
    setSquad: (updater: (atual: StudioSquad) => StudioSquad) => void;
    setRecipe: (updater: (atual: StudioRecipe) => StudioRecipe) => void;
  },
): string | null {
  try {
    if (id === "manifest") {
      const lido = manifestoDeTexto(bruto, rascunho.squad);
      rascunho.setSquad(() => lido);
    } else {
      const lida = receitaDeTexto(bruto, rascunho.recipe);
      rascunho.setRecipe(() => lida);
    }
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "Não foi possível ler este arquivo.";
  }
}
